import { describe, expect, it } from 'vitest';
import { computeLayout, containRect, type LayoutInput } from '@/lib/render/layout';
import { DEFAULT_OPTIONS, outputSize } from '@/lib/render/options';

const base: LayoutInput = { ...DEFAULT_OPTIONS, width: 1280, height: 720, webcamAspect: 4 / 3 };

const inside = (inner: { x: number; y: number; width: number; height: number }, W = 1280, H = 720) =>
  inner.x >= 0 && inner.y >= 0 && inner.x + inner.width <= W && inner.y + inner.height <= H;

describe('computeLayout', () => {
  it('slides only: content fills the frame', () => {
    const l = computeLayout(base);
    expect(l.content).toEqual({ x: 0, y: 0, width: 1280, height: 720 });
    expect(l.webcam).toBeNull();
    expect(l.chat).toBeNull();
  });

  it('picture-in-picture webcam sits in the chosen corner', () => {
    const l = computeLayout({ ...base, includeWebcam: true, webcamPosition: 'bottom-right', webcamSize: 0.25 });
    expect(l.webcam!.width).toBe(320);
    expect(l.webcam!.height).toBe(240);
    expect(l.webcam!.x + l.webcam!.width).toBeGreaterThan(1200);
    expect(l.webcam!.y + l.webcam!.height).toBeGreaterThan(680);
    expect(inside(l.webcam!)).toBe(true);
  });

  it('no webcam rect when the recording has no webcam video', () => {
    expect(computeLayout({ ...base, includeWebcam: true, webcamAspect: null }).webcam).toBeNull();
  });

  it('sidebar holds webcam and chat, content shrinks', () => {
    const l = computeLayout({
      ...base,
      includeWebcam: true,
      webcamPosition: 'side',
      includeChat: true,
      chatStyle: 'sidebar',
      side: 'right',
    });
    expect(l.sidebar).toEqual({ x: 960, y: 0, width: 320, height: 720 });
    expect(l.content).toEqual({ x: 0, y: 0, width: 960, height: 720 });
    expect(l.webcam).toEqual({ x: 960, y: 0, width: 320, height: 240 });
    expect(l.chat!.y).toBeGreaterThanOrEqual(240);
    expect(inside(l.chat!)).toBe(true);
  });

  it('overlay chat moves above a webcam in the same bottom corner', () => {
    const l = computeLayout({
      ...base,
      includeWebcam: true,
      webcamPosition: 'bottom-left',
      includeChat: true,
      chatStyle: 'overlay',
      side: 'left',
    });
    expect(l.chat!.y + l.chat!.height).toBeLessThanOrEqual(l.webcam!.y);
  });

  it('overlay chat on the other side uses the full height', () => {
    const l = computeLayout({ ...base, includeWebcam: true, includeChat: true, side: 'left' });
    expect(l.chat!.x).toBeLessThan(100);
    expect(l.chat!.y + l.chat!.height).toBeGreaterThan(690);
  });
});

describe('helpers', () => {
  it('containRect letterboxes', () => {
    expect(containRect(4, 3, { x: 0, y: 0, width: 160, height: 90 })).toEqual({ x: 20, y: 0, width: 120, height: 90 });
  });

  it('outputSize is 16:9 and even', () => {
    expect(outputSize({ height: 720 })).toEqual({ width: 1280, height: 720 });
    expect(outputSize({ height: 1080 })).toEqual({ width: 1920, height: 1080 });
  });
});
