import {
  parseChat,
  parseCursor,
  parseDeskshare,
  parseMetadata,
  parsePanZooms,
  parseShapes,
} from './parse';
import type { Recording, RecordingMedia } from './types';
import type { RecordingLocation } from './url';

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

const WEBCAM_CANDIDATES = ['video/webcams.webm', 'video/webcams.mp4'];
const AUDIO_CANDIDATES = ['audio/audio.webm', 'audio/audio.ogg', 'audio/audio.opus'];
const DESKSHARE_CANDIDATES = ['deskshare/deskshare.webm', 'deskshare/deskshare.mp4'];

async function fetchText(fetchFn: FetchFn, url: string): Promise<string | null> {
  const res = await fetchFn(url, { credentials: 'include' });
  if (!res.ok) return null;
  return res.text();
}

/** Some servers reject HEAD, so fall back to a 1-byte ranged GET. */
async function exists(fetchFn: FetchFn, url: string): Promise<boolean> {
  try {
    const head = await fetchFn(url, { method: 'HEAD', credentials: 'include' });
    if (head.ok) return true;
    if (head.status !== 405 && head.status !== 403) return false;
  } catch {
    // fall through
  }
  try {
    const res = await fetchFn(url, { headers: { Range: 'bytes=0-0' }, credentials: 'include' });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

async function firstExisting(fetchFn: FetchFn, baseUrl: string, paths: string[]) {
  for (const path of paths) {
    const url = baseUrl + path;
    if (await exists(fetchFn, url)) return url;
  }
  return undefined;
}

export async function loadRecording(
  loc: RecordingLocation,
  fetchFn: FetchFn = (input, init) => fetch(input, init),
): Promise<Recording> {
  const base = loc.baseUrl;
  const optional = (path: string) => fetchText(fetchFn, base + path).catch(() => null);

  const [metadataXml, shapesSvg, panzoomsXml, cursorXml, deskshareXml, chatXml, webcams, deskshareVideo] =
    await Promise.all([
      optional('metadata.xml'),
      optional('shapes.svg'),
      optional('panzooms.xml'),
      optional('cursor.xml'),
      optional('deskshare.xml'),
      optional('slides_new.xml'),
      firstExisting(fetchFn, base, WEBCAM_CANDIDATES),
      firstExisting(fetchFn, base, DESKSHARE_CANDIDATES),
    ]);

  const audio = webcams ? undefined : await firstExisting(fetchFn, base, AUDIO_CANDIDATES);

  if (!shapesSvg && !webcams && !audio) {
    throw new Error(
      `No recording found at ${base}. Make sure this is a "presentation" format recording and that the extension has access to the server.`,
    );
  }

  const metadata = metadataXml ? parseMetadata(metadataXml) : { name: null, duration: null };
  const shapes = shapesSvg
    ? parseShapes(shapesSvg, base)
    : { canvasSize: { width: 1600, height: 1200 }, slides: [], shapes: new Map() };
  const deskshare = deskshareXml ? parseDeskshare(deskshareXml) : [];
  const media: RecordingMedia = {
    webcams,
    audio,
    deskshare: deskshare.length > 0 ? deskshareVideo : undefined,
  };

  // metadata.xml is authoritative; otherwise use the end of the last slide.
  const duration =
    metadata.duration ?? shapes.slides.reduce((max, s) => (Number.isFinite(s.out) ? Math.max(max, s.out) : max), 0);

  return {
    id: loc.id,
    baseUrl: base,
    name: metadata.name ?? loc.id,
    duration,
    canvasSize: shapes.canvasSize,
    slides: shapes.slides,
    shapes: shapes.shapes,
    panzooms: panzoomsXml ? parsePanZooms(panzoomsXml) : [],
    cursor: cursorXml ? parseCursor(cursorXml) : [],
    deskshare,
    chat: chatXml ? parseChat(chatXml) : [],
    media,
  };
}
