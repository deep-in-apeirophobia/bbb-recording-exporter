import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadRecording } from '@/lib/bbb/load';
import type { Recording } from '@/lib/bbb/types';
import { originPattern, parseRecordingUrl } from '@/lib/bbb/url';
import { Compositor } from '@/lib/render/compositor';
import { exportRecording, suggestedFileName, type ExportProgress } from '@/lib/render/exporter';
import { DEFAULT_OPTIONS, outputSize, type ExportOptions } from '@/lib/render/options';
import { OptionsForm } from './OptionsForm';
import { formatTime } from './format';

const OPTIONS_KEY = 'local:exportOptions';

type ExportState =
  | { status: 'idle' }
  | { status: 'running'; progress: ExportProgress }
  | { status: 'done'; downloadUrl?: string; fileName: string; codecs: string }
  | { status: 'error'; message: string };

declare global {
  interface Window {
    showSaveFilePicker?: (options: {
      suggestedName?: string;
      types?: { description: string; accept: Record<string, string[]> }[];
    }) => Promise<FileSystemFileHandle>;
  }
}

export default function ExportPage() {
  const recordingUrl = useMemo(() => new URLSearchParams(location.search).get('url') ?? '', []);
  const loc = useMemo(() => parseRecordingUrl(recordingUrl), [recordingUrl]);

  const [hasAccess, setHasAccess] = useState<boolean | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [options, setOptions] = useState<ExportOptions>(DEFAULT_OPTIONS);
  const [exportState, setExportState] = useState<ExportState>({ status: 'idle' });
  const [warnings, setWarnings] = useState<string[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  // Restore saved options.
  useEffect(() => {
    storage.getItem<Partial<ExportOptions>>(OPTIONS_KEY).then((saved) => {
      if (saved) setOptions((o) => ({ ...o, ...saved }));
    });
  }, []);
  const updateOptions = useCallback((next: ExportOptions) => {
    setOptions(next);
    void storage.setItem(OPTIONS_KEY, next);
  }, []);

  useEffect(() => {
    if (!loc) return;
    browser.permissions.contains({ origins: [originPattern(loc.origin)] }).then(setHasAccess);
  }, [loc]);

  useEffect(() => {
    if (!loc || !hasAccess) return;
    setLoadError(null);
    loadRecording(loc).then(setRecording, (err: unknown) => setLoadError(String(err instanceof Error ? err.message : err)));
  }, [loc, hasAccess]);

  async function grantAccess() {
    if (!loc) return;
    setHasAccess(await browser.permissions.request({ origins: [originPattern(loc.origin)] }));
  }

  async function startExport() {
    if (!recording) return;
    const fileName = suggestedFileName(recording, options);
    let writable: FileSystemWritableFileStream | undefined;

    // Stream to disk when possible so long recordings don't have to fit in memory.
    if (window.showSaveFilePicker) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: fileName,
          types: [
            {
              description: options.format.toUpperCase() + ' video',
              accept: { [`video/${options.format}`]: [`.${options.format}`] },
            },
          ],
        });
        writable = await handle.createWritable();
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return; // user closed the picker
        setExportState({ status: 'error', message: `Could not open the file: ${String(err)}` });
        return;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setWarnings([]);
    setExportState({
      status: 'running',
      progress: { phase: 'preparing', time: 0, duration: recording.duration, speed: 0 },
    });

    try {
      const result = await exportRecording({
        recording,
        options,
        writable,
        signal: controller.signal,
        onProgress: (progress) => setExportState({ status: 'running', progress }),
        onWarning: (w) => setWarnings((ws) => [...ws, w]),
      });
      setExportState({
        status: 'done',
        fileName,
        downloadUrl: result.blob ? URL.createObjectURL(result.blob) : undefined,
        codecs: [result.videoCodec, result.audioCodec].filter(Boolean).join(' + '),
      });
    } catch (err) {
      setExportState(
        controller.signal.aborted
          ? { status: 'idle' }
          : { status: 'error', message: err instanceof Error ? err.message : String(err) },
      );
    } finally {
      abortRef.current = null;
    }
  }

  if (!loc) {
    return (
      <main className="page">
        <h1>BBB Recording Exporter</h1>
        <p className="error">Missing or invalid recording URL. Open this page from the extension popup.</p>
      </main>
    );
  }

  const running = exportState.status === 'running';

  return (
    <main className="page">
      <header>
        <h1>{recording?.name ?? 'BBB Recording Exporter'}</h1>
        <p className="muted">{recordingUrl}</p>
      </header>

      {hasAccess === false && (
        <section className="card">
          <p>The extension needs permission to read recordings from {loc.origin}.</p>
          <button className="primary" onClick={grantAccess}>
            Grant access
          </button>
        </section>
      )}

      {loadError && <p className="error">{loadError}</p>}
      {hasAccess && !recording && !loadError && <p className="muted">Loading recording…</p>}

      {recording && (
        <>
          <RecordingSummary recording={recording} />
          <div className="columns">
            <section className="card">
              <h2>Options</h2>
              <OptionsForm recording={recording} value={options} onChange={updateOptions} disabled={running} />
            </section>
            <section className="card grow">
              <h2>Preview</h2>
              <Preview recording={recording} options={options} />
            </section>
          </div>

          <section className="card">
            {warnings.map((w) => (
              <p key={w} className="warning">
                {w}
              </p>
            ))}
            <ExportStatus state={exportState} />
            <div className="actions">
              {running ? (
                <button onClick={() => abortRef.current?.abort()}>Cancel</button>
              ) : (
                <button className="primary" onClick={() => void startExport()}>
                  Export video
                </button>
              )}
            </div>
          </section>
        </>
      )}
    </main>
  );
}

function RecordingSummary({ recording }: { recording: Recording }) {
  const shapeCount = [...recording.shapes.values()].reduce((n, s) => n + s.length, 0);
  return (
    <section className="summary">
      <span>{formatTime(recording.duration)}</span>
      <span>{recording.slides.filter((s) => !s.isDeskshare).length} slides</span>
      <span>{shapeCount} annotations</span>
      <span>{recording.chat.length} chat messages</span>
      <span>{recording.media.webcams ? 'webcam/audio track' : recording.media.audio ? 'audio only' : 'no media'}</span>
      {recording.deskshare.length > 0 && <span>{recording.deskshare.length} screen shares</span>}
    </section>
  );
}

function ExportStatus({ state }: { state: ExportState }) {
  switch (state.status) {
    case 'idle':
      return null;
    case 'error':
      return <p className="error">Export failed: {state.message}</p>;
    case 'done':
      return (
        <p>
          Done ({state.codecs}).{' '}
          {state.downloadUrl ? (
            <a href={state.downloadUrl} download={state.fileName}>
              Download {state.fileName}
            </a>
          ) : (
            <>Saved as {state.fileName}.</>
          )}
        </p>
      );
    case 'running': {
      const { phase, time, duration, speed } = state.progress;
      const fraction = duration > 0 ? time / duration : 0;
      const eta = speed > 0 ? (duration - time) / speed : null;
      return (
        <div className="progress">
          <progress value={fraction} max={1} />
          <span>
            {phase === 'rendering'
              ? `${formatTime(time)} / ${formatTime(duration)} · ${speed.toFixed(1)}× realtime` +
                (eta != null ? ` · ~${formatTime(eta)} left` : '')
              : phase === 'preparing'
                ? 'Preparing…'
                : 'Finalizing…'}
          </span>
        </div>
      );
    }
  }
}

function Preview({ recording, options }: { recording: Recording; options: ExportOptions }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [time, setTime] = useState(0);
  const [compositor, setCompositor] = useState<Compositor | null>(null);
  // Video frame readers aren't re-entrant, so preview draws run one at a time.
  const drawQueue = useRef<Promise<void>>(Promise.resolve());
  const { width, height } = outputSize(options);

  // Rebuild the compositor when options change (debounced while dragging sliders).
  useEffect(() => {
    let cancelled = false;
    let created: Compositor | null = null;
    const timer = setTimeout(() => {
      Compositor.create(recording, options, (input, init) => fetch(input, init)).then((c) => {
        if (cancelled) void c.dispose();
        else {
          created = c;
          setCompositor(c);
        }
      });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void created?.dispose();
    };
  }, [recording, options]);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx || !compositor) return;
    let stale = false;
    const timer = setTimeout(() => {
      drawQueue.current = drawQueue.current.then(async () => {
        if (stale) return;
        await compositor.render(ctx, time).catch((err) => console.warn('Preview failed', err));
      });
    }, 50);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [compositor, time]);

  return (
    <div className="preview">
      <canvas ref={canvasRef} width={width} height={height} />
      <div className="scrub">
        <input
          type="range"
          min={0}
          max={Math.max(0, recording.duration - 0.1)}
          step={0.5}
          value={time}
          onChange={(e) => setTime(Number(e.target.value))}
        />
        <span>{formatTime(time)}</span>
      </div>
    </div>
  );
}
