import {
  ALL_FORMATS,
  Input,
  UrlSource,
  VideoSampleSink,
  type InputAudioTrack,
  type InputVideoTrack,
  type VideoSample,
} from 'mediabunny';

export function openMedia(url: string): Input {
  return new Input({
    source: new UrlSource(url, { requestInit: { credentials: 'include' } }),
    formats: ALL_FORMATS,
  });
}

export async function decodableVideoTrack(input: Input): Promise<InputVideoTrack | null> {
  const track = await input.getPrimaryVideoTrack();
  if (!track) return null;
  if (!(await track.canDecode())) {
    console.warn('Video track cannot be decoded by this browser', await track.getCodec());
    return null;
  }
  return track;
}

export async function decodableAudioTrack(input: Input): Promise<InputAudioTrack | null> {
  const track = await input.getPrimaryAudioTrack();
  if (!track) return null;
  if (!(await track.canDecode())) {
    console.warn('Audio track cannot be decoded by this browser', await track.getCodec());
    return null;
  }
  return track;
}

const SEEK_FORWARD_THRESHOLD = 5;

/**
 * Returns the frame showing at time t. Optimized for monotonically increasing
 * t (decodes sequentially), and re-seeks for backward or large forward jumps
 * (e.g. scrubbing the preview, or a screen share that starts later).
 *
 * The returned sample is owned by the reader and valid until the next call.
 */
export class SequentialFrameReader {
  private sink: VideoSampleSink;
  private iter: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private current: VideoSample | null = null;
  private next: VideoSample | null = null;
  private done = false;
  private lastT = -Infinity;

  constructor(track: InputVideoTrack) {
    this.sink = new VideoSampleSink(track);
  }

  async frameAt(t: number): Promise<VideoSample | null> {
    if (!this.iter || t < this.lastT || t - this.lastT > SEEK_FORWARD_THRESHOLD) {
      await this.reset();
      this.iter = this.sink.samples(t);
    }
    this.lastT = t;

    for (;;) {
      if (!this.next && !this.done) {
        const r = await this.iter!.next();
        if (r.done) this.done = true;
        else this.next = r.value;
      }
      if (this.next && (this.next.timestamp <= t || !this.current)) {
        this.current?.close();
        this.current = this.next;
        this.next = null;
        if (this.current.timestamp <= t) continue;
      }
      break;
    }
    return this.current;
  }

  async reset(): Promise<void> {
    this.current?.close();
    this.next?.close();
    this.current = this.next = null;
    this.done = false;
    await this.iter?.return();
    this.iter = null;
  }
}
