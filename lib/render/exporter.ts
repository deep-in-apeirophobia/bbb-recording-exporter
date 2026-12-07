import {
  AudioSampleSink,
  AudioSampleSource,
  BufferTarget,
  CanvasSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  StreamTarget,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  type AudioCodec,
  type Input,
  type InputAudioTrack,
  type OutputFormat,
  type StreamTargetChunk,
  type VideoCodec,
} from 'mediabunny';
import type { FetchFn } from '../bbb/load';
import type { Recording } from '../bbb/types';
import { Compositor } from './compositor';
import { outputSize, type ExportOptions } from './options';
import { openMedia } from './video';

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'finalizing' | 'done';
  /** Recording time rendered so far, seconds. */
  time: number;
  duration: number;
  /** Rendered seconds per wall-clock second. */
  speed: number;
}

export interface ExportParams {
  recording: Recording;
  options: ExportOptions;
  /** Stream straight to disk (e.g. from showSaveFilePicker). Without it the file is built in memory. */
  writable?: WritableStream<StreamTargetChunk>;
  onProgress?: (p: ExportProgress) => void;
  onWarning?: (message: string) => void;
  signal?: AbortSignal;
  fetchFn?: FetchFn;
}

export interface ExportResult {
  /** Present when no `writable` was given. */
  blob?: Blob;
  mimeType: string;
  videoCodec: VideoCodec;
  audioCodec: AudioCodec | null;
  /** True when the audio was copied without re-encoding. */
  audioCopied: boolean;
  /** Video frames actually encoded (unchanged frames are held, not re-encoded). */
  encodedFrames: number;
}

const VIDEO_CODEC_PREFERENCE: Record<ExportOptions['format'], VideoCodec[]> = {
  mp4: ['avc', 'hevc', 'vp9', 'av1'],
  webm: ['vp9', 'vp8', 'av1'],
};
const AUDIO_CODEC_PREFERENCE: Record<ExportOptions['format'], AudioCodec[]> = {
  mp4: ['aac', 'opus'],
  webm: ['opus'],
};

/**
 * Longest a still frame is held before it is re-emitted. Unchanged frames are
 * otherwise never re-encoded (variable frame rate), so a slide that stays up
 * for 10 minutes costs a handful of frames instead of 9000.
 */
const MAX_FRAME_HOLD = 5;
const KEYFRAME_INTERVAL = 5;

export async function exportRecording(params: ExportParams): Promise<ExportResult> {
  const { recording: rec, options: opts, signal } = params;
  const fetchFn: FetchFn = params.fetchFn ?? ((input, init) => fetch(input, init));
  const duration = rec.duration;
  const { width, height } = outputSize(opts);
  const report = (p: Omit<ExportProgress, 'duration'>) => params.onProgress?.({ ...p, duration });
  report({ phase: 'preparing', time: 0, speed: 0 });

  const format =
    opts.format === 'mp4'
      ? new Mp4OutputFormat({ fastStart: params.writable ? false : 'in-memory' })
      : new WebMOutputFormat();

  const videoCodec = await getFirstEncodableVideoCodec(
    VIDEO_CODEC_PREFERENCE[opts.format].filter((c) => format.getSupportedVideoCodecs().includes(c)),
    { width, height, frameRate: opts.fps },
  );
  if (!videoCodec) throw new Error(`This browser cannot encode any video codec supported by ${opts.format.toUpperCase()}.`);

  const compositor = await Compositor.create(rec, opts, fetchFn);
  if (opts.includeWebcam && !compositor.hasWebcamVideo) {
    params.onWarning?.('This recording has no webcam video; exporting slides only.');
  }

  const inputs: Input[] = [];
  const stats = { encodedFrames: 0 };
  let output: Output | null = null;
  try {
    // ---- audio (webcams.webm carries the meeting audio)
    const audioUrl = rec.media.webcams ?? rec.media.audio;
    let audioTrack: InputAudioTrack | null = null;
    if (audioUrl) {
      const input = openMedia(audioUrl);
      inputs.push(input);
      audioTrack = await input.getPrimaryAudioTrack().catch(() => null);
    }
    const audioPlan = audioTrack ? await planAudio(audioTrack, format, opts) : null;
    if (!audioPlan) params.onWarning?.('Could not find or decode the recording audio; the video will be silent.');
    const audioCodec = audioPlan?.codec ?? null;

    // ---- output
    const target = params.writable ? new StreamTarget(params.writable, { chunked: true }) : new BufferTarget();
    output = new Output({ format, target });

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { alpha: false })!;
    const videoSource = new CanvasSource(canvas, {
      codec: videoCodec,
      bitrate: QUALITY_HIGH,
      keyFrameInterval: KEYFRAME_INTERVAL,
    });
    output.addVideoTrack(videoSource, { frameRate: opts.fps });

    const audioSource = audioPlan
      ? audioPlan.copy
        ? new EncodedAudioPacketSource(audioPlan.codec)
        : new AudioSampleSource({ codec: audioPlan.codec, bitrate: 128_000 })
      : null;
    if (audioSource) output.addAudioTrack(audioSource);

    output.setMetadataTags({ title: rec.name });
    await output.start();

    const abortIfNeeded = () => {
      if (signal?.aborted) throw signal.reason ?? new DOMException('Export cancelled', 'AbortError');
    };

    const renderVideo = async () => {
      const started = performance.now();
      const frameStep = 1 / opts.fps;
      let pendingStart: number | null = null;
      let lastKey = '';
      let lastReport = 0;
      let encodedFrames = 0;

      for (let i = 0; ; i++) {
        const t = i * frameStep;
        if (t >= duration) break;
        abortIfNeeded();

        const state = await compositor.prepare(t);
        const key = Compositor.key(state);
        if (pendingStart !== null && key === lastKey && t - pendingStart < MAX_FRAME_HOLD) continue;

        // Commit the frame currently on the canvas, now that we know how long it lasts.
        if (pendingStart !== null) await videoSource.add(pendingStart, t - pendingStart);
        await compositor.draw(ctx, state);
        encodedFrames++;
        pendingStart = t;
        lastKey = key;

        const now = performance.now();
        if (now - lastReport > 250) {
          lastReport = now;
          report({ phase: 'rendering', time: t, speed: t / ((now - started) / 1000) });
        }
      }
      if (pendingStart !== null) await videoSource.add(pendingStart, Math.max(frameStep, duration - pendingStart));
      videoSource.close();
      stats.encodedFrames = encodedFrames;
    };

    const copyAudio = async () => {
      if (!audioSource || !audioTrack) return;
      if (audioSource instanceof EncodedAudioPacketSource) {
        // Same codec in and out: copy the compressed packets, no decode/encode.
        const decoderConfig = (await audioTrack.getDecoderConfig()) ?? undefined;
        let first = true;
        for await (const packet of new EncodedPacketSink(audioTrack).packets()) {
          if (packet.timestamp >= duration) break;
          abortIfNeeded();
          await audioSource.add(packet, first ? { decoderConfig } : undefined);
          first = false;
        }
      } else if (audioSource instanceof AudioSampleSource) {
        for await (const sample of new AudioSampleSink(audioTrack).samples(0, duration)) {
          try {
            abortIfNeeded();
            await audioSource.add(sample);
          } finally {
            sample.close();
          }
        }
      }
      audioSource.close();
    };

    await Promise.all([renderVideo(), copyAudio()]);

    report({ phase: 'finalizing', time: duration, speed: 0 });
    await output.finalize();
    report({ phase: 'done', time: duration, speed: 0 });

    const mimeType = await output.getMimeType();
    const blob =
      target instanceof BufferTarget && target.buffer ? new Blob([target.buffer], { type: mimeType }) : undefined;
    return {
      blob,
      mimeType,
      videoCodec,
      audioCodec,
      audioCopied: audioPlan?.copy ?? false,
      encodedFrames: stats.encodedFrames,
    };
  } catch (err) {
    if (output && output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => {});
    throw err;
  } finally {
    await compositor.dispose();
    for (const input of inputs) input.dispose();
  }
}

/**
 * Prefer copying the source audio packets untouched. BBB audio is Opus, which
 * both MP4 and WebM can hold, so this is the normal path. Re-encode only if the
 * container can't take the source codec.
 */
async function planAudio(
  track: InputAudioTrack,
  format: OutputFormat,
  opts: ExportOptions,
): Promise<{ codec: AudioCodec; copy: boolean } | null> {
  const supported = format.getSupportedAudioCodecs();
  const source = await track.getCodec().catch(() => null);
  if (source && supported.includes(source)) return { codec: source, copy: true };

  if (!(await track.canDecode().catch(() => false))) return null;
  const codec = await getFirstEncodableAudioCodec(
    AUDIO_CODEC_PREFERENCE[opts.format].filter((c) => supported.includes(c)),
    { numberOfChannels: track.numberOfChannels, sampleRate: track.sampleRate },
  );
  return codec ? { codec, copy: false } : null;
}

export function suggestedFileName(rec: Recording, opts: ExportOptions): string {
  const safe = rec.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || rec.id;
  return `${safe}.${opts.format}`;
}
