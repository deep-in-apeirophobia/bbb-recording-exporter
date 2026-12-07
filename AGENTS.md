# Agent notes

Chrome MV3 extension (WXT + React + TypeScript) that renders BigBlueButton recordings to MP4/WebM in the browser with Mediabunny/WebCodecs. See README.md for the architecture.

- Package manager: pnpm. Check work with `pnpm compile && pnpm test`. After any change under `lib/render/`, also run `pnpm e2e` and look at the PNGs/videos in `e2e/out/`; unit tests don't cover drawing or encoding.
- `lib/` must not use extension APIs (`browser.*`), so the e2e harness can run it as a plain web page. Extension-specific code goes in `entrypoints/`.
- `Compositor.draw` is async and not re-entrant: its video frame readers decode sequentially. Serialize calls.
- All recording times are in seconds. BBB XML uses seconds everywhere except `metadata.xml`, whose `<duration>` is in milliseconds.
