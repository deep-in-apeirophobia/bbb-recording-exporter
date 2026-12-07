// End-to-end check of the render/export pipeline in a real Chromium.
//   CHROME_PATH=/path/to/chromium pnpm e2e
// Writes preview PNGs and exported videos to e2e/out/ and sanity-checks them with ffprobe.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { build } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
const www = path.join(here, '.www');
const out = path.join(here, 'out');
const port = 8765;

if (!fs.existsSync(path.join(www, 'presentation'))) {
  execFileSync('bash', [path.join(here, 'make-fixture.sh'), www], { stdio: 'inherit' });
}
await build({
  root: path.join(here, 'harness'),
  base: '/harness/',
  logLevel: 'warn',
  build: { outDir: path.join(www, 'harness'), emptyOutDir: true, chunkSizeWarningLimit: 2048 },
});
fs.mkdirSync(out, { recursive: true });

const server = spawn(process.execPath, [path.join(here, 'server.mjs'), www, String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 300));

const failures = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => failures.push(`page error: ${e.message}`));
  await page.goto(`http://127.0.0.1:${port}/harness/index.html`);
  await page.waitForFunction(() => window.harnessReady);

  const previews = [
    ['slides', {}, 6],
    ['webcam-chat', { includeWebcam: true, includeChat: true }, 6],
    ['sidebar', { includeWebcam: true, webcamPosition: 'side', includeChat: true, chatStyle: 'sidebar', side: 'right' }, 6],
    ['deskshare', { includeWebcam: true, includeChat: true }, 14],
    ['zoom', { includeChat: true }, 25],
  ];
  for (const [name, opts, t] of previews) {
    const dataUrl = await page.evaluate(([o, t]) => window.renderPreview(o, t), [opts, t]);
    fs.writeFileSync(path.join(out, `preview-${name}.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));
  }

  const exports = [
    ['slides', { fps: 10 }],
    ['webcam-chat', { includeWebcam: true, includeChat: true }],
    ['sidebar', { includeWebcam: true, webcamPosition: 'side', includeChat: true, chatStyle: 'sidebar', format: 'webm' }],
  ];
  for (const [name, opts] of exports) {
    const r = await page.evaluate((o) => window.runExport(o), opts);
    const file = path.join(out, `export-${name}.${opts.format ?? 'mp4'}`);
    fs.writeFileSync(file, Buffer.from(r.b64, 'base64'));
    console.log(`${name}: ${r.mimeType}, ${r.ms} ms${r.warnings.length ? `, warnings: ${r.warnings.join('; ')}` : ''}`);

    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type', '-of', 'json', file]),
    );
    const duration = Number(probe.format.duration);
    const types = probe.streams.map((s) => s.codec_type).sort().join(',');
    if (Math.abs(duration - 30) > 0.5) failures.push(`${name}: duration ${duration}, expected ~30`);
    if (types !== 'audio,video') failures.push(`${name}: streams ${types}, expected audio,video`);
  }
} finally {
  await browser.close();
  server.kill();
}

if (failures.length) {
  console.error('FAILED:\n' + failures.join('\n'));
  process.exit(1);
}
console.log(`OK - outputs in ${out}`);
