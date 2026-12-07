import type {
  ChatMessage,
  CursorEvent,
  DeskshareEvent,
  PanZoomEvent,
  Shape,
  SlideImage,
  ViewBox,
} from './types';

/**
 * Parsers for the files the BBB "presentation" playback format publishes under
 * `/presentation/<recordingId>/`. All of them are tolerant: unknown/missing
 * attributes are skipped rather than throwing, since BBB versions differ.
 */

function parseXml(text: string, type: DOMParserSupportedType = 'application/xml'): Document {
  const doc = new DOMParser().parseFromString(text, type);
  const error = doc.getElementsByTagName('parsererror')[0];
  if (error) throw new Error(`Invalid XML: ${error.textContent?.slice(0, 200) ?? ''}`);
  return doc;
}

function num(value: string | null | undefined, fallback = NaN): number {
  if (value == null || value === '') return fallback;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

function byTag(root: Document | Element, tag: string): Element[] {
  return Array.from(root.getElementsByTagName(tag));
}

function hasClass(el: Element, cls: string): boolean {
  return (el.getAttribute('class') ?? '').split(/\s+/).includes(cls);
}

function childText(el: Element, tag: string): string | null {
  return el.getElementsByTagName(tag)[0]?.textContent?.trim() ?? null;
}

// ---------------------------------------------------------------- metadata.xml

export interface Metadata {
  name: string | null;
  /** Seconds, or null if not present. */
  duration: number | null;
}

export function parseMetadata(text: string): Metadata {
  const doc = parseXml(text);
  const meta = doc.getElementsByTagName('meta')[0];
  const name =
    (meta && (childText(meta, 'meetingName') ?? childText(meta, 'meeting-name'))) ||
    doc.getElementsByTagName('meeting')[0]?.getAttribute('name') ||
    null;

  const playback = doc.getElementsByTagName('playback')[0];
  const durationMs = playback ? num(childText(playback, 'duration')) : NaN;

  return { name, duration: Number.isFinite(durationMs) && durationMs > 0 ? durationMs / 1000 : null };
}

// ------------------------------------------------------------------ shapes.svg

export interface ShapesData {
  canvasSize: { width: number; height: number };
  slides: SlideImage[];
  shapes: Map<string, Shape[]>;
}

export function parseShapes(text: string, baseUrl: string): ShapesData {
  const doc = parseXml(text, 'image/svg+xml');
  const root = doc.documentElement;

  const rootBox = parseViewBox(root.getAttribute('viewBox'));
  const canvasSize = {
    width: rootBox?.width ?? num(root.getAttribute('width'), 1600),
    height: rootBox?.height ?? num(root.getAttribute('height'), 1200),
  };

  const slides: SlideImage[] = [];
  for (const img of byTag(doc, 'image')) {
    const id = img.getAttribute('id');
    const href = img.getAttribute('xlink:href') ?? img.getAttribute('href');
    if (!id || !href) continue;
    const isIn = num(img.getAttribute('in'));
    const isOut = num(img.getAttribute('out'));
    if (!Number.isFinite(isIn) || !Number.isFinite(isOut)) continue;
    slides.push({
      id,
      url: new URL(href, baseUrl).toString(),
      in: isIn,
      out: isOut,
      x: num(img.getAttribute('x'), 0),
      y: num(img.getAttribute('y'), 0),
      width: num(img.getAttribute('width'), canvasSize.width),
      height: num(img.getAttribute('height'), canvasSize.height),
      isDeskshare: /deskshare/i.test(href),
    });
  }
  slides.sort((a, b) => a.in - b.in);

  const serializer = new XMLSerializer();
  const shapes = new Map<string, Shape[]>();
  for (const canvas of byTag(doc, 'g')) {
    if (!hasClass(canvas, 'canvas')) continue;
    const imageId = canvas.getAttribute('image');
    if (!imageId) continue;

    const list: Shape[] = [];
    for (const g of byTag(canvas, 'g')) {
      if (!hasClass(g, 'shape')) continue;
      const id = g.getAttribute('id') ?? `shape${list.length}`;
      const timestamp = num(g.getAttribute('timestamp'));
      if (!Number.isFinite(timestamp)) continue;
      const undoRaw = num(g.getAttribute('undo'), -1);

      const clone = g.cloneNode(true) as Element;
      const style = (clone.getAttribute('style') ?? '').replace(/visibility\s*:\s*hidden\s*;?/gi, '');
      if (style.trim()) clone.setAttribute('style', style);
      else clone.removeAttribute('style');

      list.push({
        id,
        shapeId: g.getAttribute('shape') ?? id,
        timestamp,
        undo: undoRaw < 0 ? Infinity : undoRaw,
        svg: serializer.serializeToString(clone),
      });
    }
    list.sort((a, b) => a.timestamp - b.timestamp);
    const existing = shapes.get(imageId);
    shapes.set(imageId, existing ? [...existing, ...list].sort((a, b) => a.timestamp - b.timestamp) : list);
  }

  return { canvasSize, slides, shapes };
}

export function parseViewBox(value: string | null | undefined): ViewBox | null {
  if (!value) return null;
  const parts = value.trim().split(/[\s,]+/).map((p) => Number.parseFloat(p));
  if (parts.length !== 4 || parts.some((p) => !Number.isFinite(p))) return null;
  const [x, y, width, height] = parts as [number, number, number, number];
  if (width <= 0 || height <= 0) return null;
  return { x, y, width, height };
}

// --------------------------------------------------------------- panzooms.xml

export function parsePanZooms(text: string): PanZoomEvent[] {
  const doc = parseXml(text);
  const events: PanZoomEvent[] = [];
  for (const ev of byTag(doc, 'event')) {
    const timestamp = num(ev.getAttribute('timestamp'));
    const viewBox = parseViewBox(childText(ev, 'viewBox'));
    if (Number.isFinite(timestamp) && viewBox) events.push({ timestamp, viewBox });
  }
  return events.sort((a, b) => a.timestamp - b.timestamp);
}

// ----------------------------------------------------------------- cursor.xml

export function parseCursor(text: string): CursorEvent[] {
  const doc = parseXml(text);
  const events: CursorEvent[] = [];
  for (const ev of byTag(doc, 'event')) {
    const timestamp = num(ev.getAttribute('timestamp'));
    const raw = childText(ev, 'cursor');
    if (!Number.isFinite(timestamp) || !raw) continue;
    const [x, y] = raw.split(/[\s,]+/).map((p) => Number.parseFloat(p));
    if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    events.push({ timestamp, x, y });
  }
  return events.sort((a, b) => a.timestamp - b.timestamp);
}

// -------------------------------------------------------------- deskshare.xml

export function parseDeskshare(text: string): DeskshareEvent[] {
  const doc = parseXml(text);
  const events: DeskshareEvent[] = [];
  for (const ev of byTag(doc, 'event')) {
    const start = num(ev.getAttribute('start_timestamp'));
    const stop = num(ev.getAttribute('stop_timestamp'));
    if (!Number.isFinite(start) || !Number.isFinite(stop) || stop <= start) continue;
    events.push({
      start,
      stop,
      width: num(ev.getAttribute('video_width'), 1280),
      height: num(ev.getAttribute('video_height'), 720),
    });
  }
  return events.sort((a, b) => a.start - b.start);
}

// ------------------------------------------------------------- slides_new.xml

export function parseChat(text: string): ChatMessage[] {
  const doc = parseXml(text);
  const messages: ChatMessage[] = [];
  for (const el of byTag(doc, 'chattimeline')) {
    const target = el.getAttribute('target');
    if (target && target !== 'chat') continue;
    const time = num(el.getAttribute('in'));
    if (!Number.isFinite(time)) continue;
    const out = num(el.getAttribute('out'), Infinity);
    const message = htmlToText(el.getAttribute('message') ?? '');
    if (!message) continue;
    messages.push({
      time,
      out: out > time ? out : Infinity,
      name: (el.getAttribute('name') ?? '').trim() || 'Unknown',
      message,
      senderId: el.getAttribute('senderId') ?? undefined,
    });
  }
  // Stable sort keeps original order for messages with equal timestamps.
  return messages.sort((a, b) => a.time - b.time);
}

/** Chat messages are stored as (escaped) HTML, e.g. links are `<a href=...>`. */
export function htmlToText(html: string): string {
  if (!/[<&]/.test(html)) return html.trim();
  const doc = new DOMParser().parseFromString(`<body>${html.replace(/<br\s*\/?>/gi, '\n')}</body>`, 'text/html');
  return (doc.body.textContent ?? '').trim();
}
