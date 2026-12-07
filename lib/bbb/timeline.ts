import type {
  ChatMessage,
  CursorEvent,
  DeskshareEvent,
  Recording,
  Shape,
  SlideImage,
  ViewBox,
} from './types';

/** Index of the last item with `time(item) <= t`, or -1. `items` must be sorted by time. */
export function lastIndexAtOrBefore<T>(items: readonly T[], t: number, time: (item: T) => number): number {
  let lo = 0;
  let hi = items.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (time(items[mid]!) <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

export function slideAt(rec: Recording, t: number): SlideImage | null {
  const i = lastIndexAtOrBefore(rec.slides, t, (s) => s.in);
  // Walk back in case of overlapping intervals.
  for (let j = i; j >= 0; j--) {
    const s = rec.slides[j]!;
    if (s.in <= t && t < s.out) return s;
  }
  return null;
}

export function viewBoxAt(rec: Recording, slide: SlideImage, t: number): ViewBox {
  const full: ViewBox = { x: slide.x, y: slide.y, width: slide.width, height: slide.height };
  const i = lastIndexAtOrBefore(rec.panzooms, t, (e) => e.timestamp);
  const ev = i >= 0 ? rec.panzooms[i] : undefined;
  // A pan/zoom from before this slide appeared belongs to a previous slide.
  if (!ev || ev.timestamp < slide.in - 0.5) return full;
  return ev.viewBox;
}

/**
 * Shapes visible on a slide at time t. A shape drawn in several steps is
 * recorded as multiple versions sharing `shapeId`; only the newest one shows.
 */
export function visibleShapes(rec: Recording, slideId: string, t: number): Shape[] {
  const all = rec.shapes.get(slideId);
  if (!all?.length) return [];
  const latest = new Map<string, Shape>();
  for (const shape of all) {
    if (shape.timestamp > t) break;
    // Iterating in timestamp order, so an undone version also drops older versions of the shape.
    if (t >= shape.undo) latest.delete(shape.shapeId);
    else latest.set(shape.shapeId, shape);
  }
  return [...latest.values()].sort((a, b) => a.timestamp - b.timestamp);
}

export function cursorAt(rec: Recording, t: number): CursorEvent | null {
  const i = lastIndexAtOrBefore(rec.cursor, t, (e) => e.timestamp);
  const ev = i >= 0 ? rec.cursor[i]! : null;
  if (!ev || ev.x < 0 || ev.y < 0) return null;
  return ev;
}

export function deskshareAt(rec: Recording, t: number): DeskshareEvent | null {
  const i = lastIndexAtOrBefore(rec.deskshare, t, (e) => e.start);
  const ev = i >= 0 ? rec.deskshare[i]! : null;
  return ev && t < ev.stop ? ev : null;
}

/**
 * Indexes of chat messages that should be on screen at time t.
 * `lifetime` = seconds a message stays visible (0 = until cleared).
 */
export function visibleChatIndexes(
  chat: readonly ChatMessage[],
  t: number,
  lifetime: number,
  maxMessages: number,
): number[] {
  const last = lastIndexAtOrBefore(chat, t, (m) => m.time);
  const result: number[] = [];
  for (let i = last; i >= 0 && result.length < maxMessages; i--) {
    const m = chat[i]!;
    if (lifetime > 0 && t - m.time >= lifetime) break; // older ones expired too
    if (t >= m.out) continue;
    result.push(i);
  }
  return result.reverse();
}
