import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  htmlToText,
  parseChat,
  parseCursor,
  parseDeskshare,
  parseMetadata,
  parsePanZooms,
  parseShapes,
  parseViewBox,
} from '@/lib/bbb/parse';

const fixture = (name: string) => readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');
const BASE = 'https://bbb.example.com/presentation/183f0bf3a0982a127bdb8161e0c44eb696b3e75c-1700000000000/';

describe('parseMetadata', () => {
  it('reads name and duration', () => {
    expect(parseMetadata(fixture('metadata.xml'))).toEqual({ name: 'Linear Algebra – Week 3', duration: 120 });
  });

  it('falls back to meeting@name', () => {
    const xml = '<recording><meeting name="Room A"/><playback><duration>5000</duration></playback></recording>';
    expect(parseMetadata(xml)).toEqual({ name: 'Room A', duration: 5 });
  });
});

describe('parseShapes', () => {
  const data = parseShapes(fixture('shapes.svg'), BASE);

  it('uses the root viewBox as canvas size', () => {
    expect(data.canvasSize).toEqual({ width: 1600, height: 1200 });
  });

  it('parses slide images with absolute URLs', () => {
    expect(data.slides.map((s) => s.id)).toEqual(['image0', 'image1', 'image2', 'image3']);
    expect(data.slides[1]).toMatchObject({
      url: `${BASE}presentation/abc123-1/slide-1.png`,
      in: 12.5,
      out: 80,
      y: 150,
      width: 1600,
      height: 900,
      isDeskshare: false,
    });
    expect(data.slides[2]!.isDeskshare).toBe(true);
  });

  it('parses shapes per slide and makes them visible', () => {
    const shapes = data.shapes.get('image1')!;
    expect(shapes.map((s) => [s.id, s.shapeId, s.timestamp, s.undo])).toEqual([
      ['image1-draw1', 'shape-a', 20.1, Infinity],
      ['image1-draw2', 'shape-a', 21, Infinity],
      ['image1-draw3', 'shape-b', 25, 30],
    ]);
    expect(shapes[0]!.svg).not.toContain('hidden');
    expect(shapes[0]!.svg).toContain('stroke:#ff0000');
    expect(shapes[0]!.svg).toContain('<path');
    expect(shapes[2]!.svg).not.toContain('style=');
  });
});

describe('small event files', () => {
  it('parses pan/zoom', () => {
    expect(parsePanZooms(fixture('panzooms.xml'))[2]).toEqual({
      timestamp: 40,
      viewBox: { x: 400, y: 375, width: 800, height: 450 },
    });
  });

  it('parses cursor', () => {
    expect(parseCursor(fixture('cursor.xml'))).toEqual([
      { timestamp: 13, x: 0.5, y: 0.25 },
      { timestamp: 14, x: -1, y: -1 },
    ]);
  });

  it('parses deskshare', () => {
    expect(parseDeskshare(fixture('deskshare.xml'))).toEqual([{ start: 80, stop: 95, width: 1920, height: 1080 }]);
  });

  it('rejects bad viewBoxes', () => {
    expect(parseViewBox('0 0 0 10')).toBeNull();
    expect(parseViewBox('a b c d')).toBeNull();
    expect(parseViewBox('1,2,3,4')).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });
});

describe('parseChat', () => {
  const chat = parseChat(fixture('slides_new.xml'));

  it('keeps chat messages sorted, skipping empty and non-chat entries', () => {
    expect(chat.map((m) => m.name)).toEqual(['Alice', 'Carol', 'Bob']);
  });

  it('turns HTML into plain text', () => {
    expect(chat[2]!.message).toBe('Slides: https://example.com');
    expect(chat[1]!.message).toBe('Fish & chips');
  });

  it('reads out times', () => {
    expect(chat[0]!.out).toBe(Infinity);
    expect(chat[1]!.out).toBe(50);
  });

  it('htmlToText handles line breaks', () => {
    expect(htmlToText('a<br/>b')).toBe('a\nb');
  });
});
