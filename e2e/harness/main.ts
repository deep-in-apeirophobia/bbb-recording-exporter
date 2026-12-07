// Exposes the export pipeline to the e2e driver. Runs as a normal web page
// served from the same origin as the fixture recording (no extension APIs).
import { loadRecording } from '../../lib/bbb/load';
import { parseRecordingUrl } from '../../lib/bbb/url';
import { Compositor } from '../../lib/render/compositor';
import { exportRecording } from '../../lib/render/exporter';
import { DEFAULT_OPTIONS, type ExportOptions } from '../../lib/render/options';

const ID = '183f0bf3a0982a127bdb8161e0c44eb696b3e75c-1700000000000';
const location_ = parseRecordingUrl(`${location.origin}/playback/presentation/2.3/${ID}`)!;
const fetchFn = (input: string, init?: RequestInit) => fetch(input, init);

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

Object.assign(window, {
  async runExport(overrides: Partial<ExportOptions>) {
    const recording = await loadRecording(location_);
    const warnings: string[] = [];
    const started = performance.now();
    const res = await exportRecording({
      recording,
      options: { ...DEFAULT_OPTIONS, ...overrides },
      onWarning: (w) => warnings.push(w),
    });
    return {
      b64: await toBase64(res.blob!),
      mimeType: res.mimeType,
      audioCopied: res.audioCopied,
      encodedFrames: res.encodedFrames,
      warnings,
      ms: Math.round(performance.now() - started),
    };
  },

  async renderPreview(overrides: Partial<ExportOptions>, t: number) {
    const recording = await loadRecording(location_);
    const c = await Compositor.create(recording, { ...DEFAULT_OPTIONS, ...overrides }, fetchFn);
    const canvas = document.getElementById('c') as HTMLCanvasElement;
    await c.render(canvas.getContext('2d')!, t);
    await c.dispose();
    return canvas.toDataURL('image/png');
  },

  harnessReady: true,
});
