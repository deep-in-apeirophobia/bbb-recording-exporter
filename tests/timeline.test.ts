import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseChat, parseCursor, parseDeskshare, parsePanZooms, parseShapes } from '@/lib/bbb/parse';
import {
  cursorAt,
  deskshareAt,
  lastIndexAtOrBefore,
  slideAt,
  viewBoxAt,
  visibleChatIndexes,
  visibleShapes,
} from '@/lib/bbb/timeline';
import type { Recording } from '@/lib/bbb/types';

const fixture = (name: string) => readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');
const BASE = 'https://bbb.example.com/presentation/x/';

function recording(): Recording {
  const shapes = parseShapes(fixture('shapes.svg'), BASE);
  return {
    id: 'x',
    baseUrl: BASE,
    name: 'test',
    duration: 120,
    ...shapes,
    panzooms: parsePanZooms(fixture('panzooms.xml')),
    cursor: parseCursor(fixture('cursor.xml')),
    deskshare: parseDeskshare(fixture('deskshare.xml')),
    chat: parseChat(fixture('slides_new.xml')),
    media: {},
  };
}

describe('lastIndexAtOrBefore', () => {
  const items = [1, 2, 2, 5];
  it.each([
    [0, -1],
    [1, 0],
    [2, 2],
    [4.9, 2],
    [100, 3],
  ])('t=%s → %s', (t, expected) => {
    expect(lastIndexAtOrBefore(items, t, (x) => x)).toBe(expected);
  });
});

describe('recording timeline', () => {
  const rec = recording();

  it('finds the active slide', () => {
    expect(slideAt(rec, 0)?.id).toBe('image0');
    expect(slideAt(rec, 12.5)?.id).toBe('image1');
    expect(slideAt(rec, 85)?.isDeskshare).toBe(true);
    expect(slideAt(rec, 500)).toBeNull();
  });

  it('applies pan/zoom', () => {
    const slide = slideAt(rec, 50)!;
    expect(viewBoxAt(rec, slide, 20)).toEqual({ x: 0, y: 150, width: 1600, height: 900 });
    expect(viewBoxAt(rec, slide, 50)).toEqual({ x: 400, y: 375, width: 800, height: 450 });
  });

  it('ignores pan/zoom from a previous slide', () => {
    const slide = slideAt(rec, 100)!;
    expect(viewBoxAt(rec, slide, 100)).toEqual({ x: 0, y: 150, width: 1600, height: 900 });
  });

  it('shows the latest version of each shape and respects undo', () => {
    const ids = (t: number) => visibleShapes(rec, 'image1', t).map((s) => s.id);
    expect(ids(20)).toEqual([]);
    expect(ids(20.5)).toEqual(['image1-draw1']);
    expect(ids(22)).toEqual(['image1-draw2']);
    expect(ids(26)).toEqual(['image1-draw2', 'image1-draw3']);
    expect(ids(30)).toEqual(['image1-draw2']);
  });

  it('tracks the cursor and hides it on negative coords', () => {
    expect(cursorAt(rec, 12)).toBeNull();
    expect(cursorAt(rec, 13.5)).toMatchObject({ x: 0.5, y: 0.25 });
    expect(cursorAt(rec, 15)).toBeNull();
  });

  it('detects screen sharing', () => {
    expect(deskshareAt(rec, 79)).toBeNull();
    expect(deskshareAt(rec, 80)).not.toBeNull();
    expect(deskshareAt(rec, 95)).toBeNull();
  });
});

describe('visibleChatIndexes', () => {
  const chat = recording().chat; // Alice 15.2, Carol 16 (out 50), Bob 18

  it('shows messages that have been sent', () => {
    expect(visibleChatIndexes(chat, 15, 0, 10)).toEqual([]);
    expect(visibleChatIndexes(chat, 18, 0, 10)).toEqual([0, 1, 2]);
  });

  it('expires messages after their lifetime', () => {
    expect(visibleChatIndexes(chat, 25.5, 10, 10)).toEqual([1, 2]);
    expect(visibleChatIndexes(chat, 40, 10, 10)).toEqual([]);
  });

  it('drops cleared messages and caps the count', () => {
    expect(visibleChatIndexes(chat, 60, 0, 10)).toEqual([0, 2]);
    expect(visibleChatIndexes(chat, 18, 0, 2)).toEqual([1, 2]);
  });
});
