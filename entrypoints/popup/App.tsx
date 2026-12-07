import { useEffect, useState } from 'react';
import { originPattern, parseRecordingUrl } from '@/lib/bbb/url';

export default function App() {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    browser.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (tab?.url && parseRecordingUrl(tab.url)) setUrl(tab.url);
    });
  }, []);

  const location = parseRecordingUrl(url);

  async function openExporter() {
    if (!location) return;
    setError(null);
    // Must run inside the click handler: permission prompts need a user gesture.
    const granted = await browser.permissions
      .request({ origins: [originPattern(location.origin)] })
      .catch(() => false);
    if (!granted) {
      setError(`Access to ${location.origin} is needed to download the recording.`);
      return;
    }
    const page = browser.runtime.getURL('/export.html');
    await browser.tabs.create({ url: `${page}?url=${encodeURIComponent(url)}` });
    window.close();
  }

  return (
    <main className="popup">
      <h1>BBB Recording Exporter</h1>
      <label className="field">
        <span>Recording URL</span>
        <input
          type="url"
          value={url}
          placeholder="https://bbb.example.com/playback/presentation/2.3/…"
          onChange={(e) => setUrl(e.target.value)}
        />
      </label>
      {url && !location && <p className="hint error">This doesn't look like a BBB recording URL.</p>}
      {!url && <p className="hint">Open a BigBlueButton recording, or paste its playback link.</p>}
      {error && <p className="hint error">{error}</p>}
      <button className="primary" disabled={!location} onClick={openExporter}>
        Open exporter
      </button>
    </main>
  );
}
