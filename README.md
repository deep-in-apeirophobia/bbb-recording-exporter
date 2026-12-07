<img src="assets/icon.svg" width="64" height="64" alt="">

# BBB Recording Exporter

A Chrome extension that turns a BigBlueButton recording (the "presentation"
playback format) into one video file you can play anywhere.

- **Slides + audio**: slides, whiteboard annotations, pan/zoom, the presenter
  cursor and screen sharing, with the meeting audio.
- **Slides + audio + webcam**: the teacher's webcam as picture-in-picture in any
  corner, or in a sidebar.
- **Chat overlay**: chat messages in a Twitch-style overlay that fades each
  message out after a set time, or in a sidebar column.

Everything runs in the browser with WebCodecs (via
[Mediabunny](https://mediabunny.dev)). No server is involved and nothing is
uploaded. Output is MP4 (H.264) or WebM (VP9). Chrome writes the file straight
to disk, so long lectures don't have to fit in memory.

## Install

Download the latest `bbb-recording-exporter-*-chrome.zip` from
[Releases](../../releases) (or the `extension-chrome` artifact of a CI run), then:

1. Unzip it to a folder you'll keep.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

## Usage

1. Open a recording, e.g. `https://bbb.example.com/playback/presentation/2.3/<id>`.
2. Click the extension icon and choose **Open exporter**. Chrome asks for access
   to that BBB server the first time.
3. Pick the options, scrub the preview, then click **Export video** and choose
   where to save the file.

You can also paste a playback link into the popup.

## Development

```sh
pnpm install
pnpm dev          # opens Chrome with the extension loaded and hot reload
pnpm build        # production build in .output/chrome-mv3 (load unpacked)
pnpm zip          # zip for the Chrome Web Store
pnpm compile      # typecheck
pnpm test         # unit tests (parsers, timeline, layout)
pnpm e2e          # renders a synthetic recording in headless Chromium
```

`pnpm e2e` needs `ffmpeg`, `ffprobe` and ImageMagick (`magick`) to generate the
fixture, plus a Chromium. Set `CHROME_PATH` if Playwright can't find one. It
writes preview PNGs and exported videos to `e2e/out/`; look at them after you
change rendering.

## CI and releases

- `.github/workflows/ci.yml` runs on pushes to `main` and on PRs. It
  typechecks, runs the unit tests, builds the zip (uploaded as the
  `extension-chrome` artifact) and runs the e2e render in Google Chrome. The
  e2e previews and videos are uploaded as the `e2e-output` artifact.
- `.github/workflows/release.yml` runs on `v*` tags. It builds the zip and
  attaches it to a GitHub release. Bump `version` in `package.json` first; the
  tag must match it (`v0.1.0`).

## How it works

```
popup ──(recording URL)──▶ export page
                            │
                            ├─ lib/bbb/load.ts      fetch metadata.xml, shapes.svg, panzooms.xml,
                            │                       cursor.xml, deskshare.xml, slides_new.xml, media URLs
                            ├─ lib/bbb/parse.ts     XML/SVG → typed timeline data
                            ├─ lib/bbb/timeline.ts  "what is visible at time t" lookups
                            │
                            ├─ lib/render/compositor.ts  draws one frame at time t (preview + export)
                            │    ├─ slides.ts       slide bitmap + viewBox + rasterized SVG annotations + cursor
                            │    ├─ video.ts        sequential WebCodecs decode of webcams/deskshare video
                            │    ├─ chat.ts         Twitch-style chat (wrapping, name colors, fade)
                            │    └─ layout.ts       where content, webcam and chat go
                            │
                            └─ lib/render/exporter.ts  frame loop → CanvasSource, audio → AudioSampleSource,
                                                       muxed by Mediabunny to MP4/WebM
```

What gets re-encoded, and what doesn't:

- **Audio is copied, not re-encoded.** BBB records Opus, which MP4 and WebM can
  both hold, so the compressed packets go straight into the output. The audio
  is only decoded and re-encoded if the container can't take the source codec.
- **Video is variable frame rate.** Each frame has a cheap "state key" (slide,
  viewBox, visible shapes, cursor, chat, plus the *source* timestamp of any
  webcam or screen-share frame). A frame is encoded only when its key changes,
  and a still frame is re-emitted at most every 5 s. A slides-only lecture
  encodes a few frames per slide change. A webcam or screen share is never
  encoded at more than its own frame rate, whatever output fps you choose.
- **Incremental drawing.** When only the webcam changed, the exporter repaints
  just the webcam box instead of the whole frame. The e2e test checks this
  against a full redraw with PSNR.

The composited picture (slides + webcam + chat) doesn't exist in the source
files, so the video track itself always has to be encoded.

### BBB files used (under `/presentation/<recordingId>/`)

| File | Used for |
| --- | --- |
| `metadata.xml` | meeting name, duration |
| `shapes.svg` | slide images (`<image in out>`), annotations (`g.canvas > g.shape` with `timestamp`/`undo`) |
| `panzooms.xml` | viewBox per time (zoom/pan) |
| `cursor.xml` | presenter cursor, as fractions of the slide; negative means hidden |
| `deskshare.xml` + `deskshare/deskshare.{webm,mp4}` | screen-share intervals and video |
| `slides_new.xml` | chat (`<chattimeline in name message>`) |
| `video/webcams.{webm,mp4}` | meeting audio + webcam video |
| `audio/audio.{webm,ogg}` | audio fallback for old recordings |

## Known limitations / TODO

- Tested against hand-built fixtures that follow the BBB 2.3+ format, not yet
  against a real recording. Check cursor positions and text annotations
  (`foreignObject`) on a real one.
- Only the "presentation" playback format is supported; "video" format
  recordings are already a single file.
- AAC encoding isn't available in every Chrome build (e.g. some Linux builds).
  MP4 then falls back to Opus audio, which plays in Chrome, VLC and mpv, but not
  in QuickTime.
- Shared notes, captions, polls and external videos are not rendered yet.
