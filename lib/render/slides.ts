import type { FetchFn } from '../bbb/load';
import { cursorAt, slideAt, viewBoxAt, visibleShapes } from '../bbb/timeline';
import type { Recording, Shape, SlideImage, ViewBox } from '../bbb/types';
import { containRect, type Rect } from './layout';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

/** Tiny LRU so long presentations don't keep every decoded slide in memory. */
class Lru<K, V> {
  private map = new Map<K, V>();
  constructor(
    private readonly max: number,
    private readonly onEvict?: (v: V) => void,
  ) {}
  get(key: K): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: K, value: V) {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next().value as K;
      const v = this.map.get(oldest)!;
      this.map.delete(oldest);
      this.onEvict?.(v);
    }
  }
  clear() {
    for (const v of this.map.values()) this.onEvict?.(v);
    this.map.clear();
  }
}

export interface SlideState {
  slide: SlideImage;
  viewBox: ViewBox;
  shapes: Shape[];
  cursor: { x: number; y: number } | null;
}

export interface SlideRenderOptions {
  annotations: boolean;
  cursor: boolean;
}

export class SlideRenderer {
  private bitmaps = new Lru<string, Promise<ImageBitmap | null>>(6, (p) => void p.then((b) => b?.close()));
  private overlays = new Lru<string, Promise<ImageBitmap | null>>(4, (p) => void p.then((b) => b?.close()));

  constructor(
    private readonly rec: Recording,
    private readonly opts: SlideRenderOptions,
    private readonly fetchFn: FetchFn,
  ) {}

  stateAt(t: number): SlideState | null {
    const slide = slideAt(this.rec, t);
    if (!slide || slide.isDeskshare) return null;
    const cursorEv = this.opts.cursor ? cursorAt(this.rec, t) : null;
    return {
      slide,
      viewBox: viewBoxAt(this.rec, slide, t),
      shapes: this.opts.annotations ? visibleShapes(this.rec, slide.id, t) : [],
      cursor: cursorEv ? { x: cursorEv.x, y: cursorEv.y } : null,
    };
  }

  static key(state: SlideState | null): string {
    if (!state) return '-';
    const vb = state.viewBox;
    const c = state.cursor ? `${state.cursor.x.toFixed(3)},${state.cursor.y.toFixed(3)}` : '';
    return `${state.slide.id}|${vb.x},${vb.y},${vb.width},${vb.height}|${state.shapes.map((s) => s.id).join(',')}|${c}`;
  }

  async draw(ctx: Ctx, area: Rect, state: SlideState): Promise<void> {
    const { slide, viewBox: vb } = state;
    const dst = containRect(vb.width, vb.height, area);
    const scale = dst.width / vb.width;

    ctx.save();
    ctx.beginPath();
    ctx.rect(dst.x, dst.y, dst.width, dst.height);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(dst.x, dst.y, dst.width, dst.height);

    const bitmap = await this.bitmap(slide);
    if (bitmap) {
      ctx.drawImage(
        bitmap,
        dst.x + (slide.x - vb.x) * scale,
        dst.y + (slide.y - vb.y) * scale,
        slide.width * scale,
        slide.height * scale,
      );
    }

    if (state.shapes.length > 0) {
      const overlay = await this.overlay(state, Math.round(dst.width), Math.round(dst.height));
      if (overlay) ctx.drawImage(overlay, dst.x, dst.y, dst.width, dst.height);
    }

    if (state.cursor) {
      // Cursor coordinates are fractions of the slide image.
      const cx = dst.x + (slide.x + state.cursor.x * slide.width - vb.x) * scale;
      const cy = dst.y + (slide.y + state.cursor.y * slide.height - vb.y) * scale;
      const r = Math.max(4, area.height / 140);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 0, 0, 0.85)';
      ctx.fill();
    }
    ctx.restore();
  }

  dispose() {
    this.bitmaps.clear();
    this.overlays.clear();
  }

  private bitmap(slide: SlideImage): Promise<ImageBitmap | null> {
    let p = this.bitmaps.get(slide.url);
    if (!p) {
      p = this.fetchFn(slide.url, { credentials: 'include' })
        .then((res) => (res.ok ? res.blob() : null))
        .then((blob) => (blob ? createImageBitmap(blob) : null))
        .catch((err) => {
          console.warn('Failed to load slide', slide.url, err);
          return null;
        });
      this.bitmaps.set(slide.url, p);
    }
    return p;
  }

  /** Rasterize the visible annotation shapes for the current viewBox into a transparent bitmap. */
  private overlay(state: SlideState, width: number, height: number): Promise<ImageBitmap | null> {
    const key = `${SlideRenderer.key({ ...state, cursor: null })}|${width}x${height}`;
    let p = this.overlays.get(key);
    if (!p) {
      p = rasterizeSvg(buildAnnotationSvg(state, width, height), width, height).catch((err) => {
        console.warn('Failed to render annotations', err);
        return null;
      });
      this.overlays.set(key, p);
    }
    return p;
  }
}

export function buildAnnotationSvg(state: SlideState, width: number, height: number): string {
  const vb = state.viewBox;
  return (
    `<svg xmlns="${SVG_NS}" xmlns:xlink="${XLINK_NS}" width="${width}" height="${height}" ` +
    `viewBox="${vb.x} ${vb.y} ${vb.width} ${vb.height}" preserveAspectRatio="xMidYMid meet">` +
    state.shapes.map((s) => s.svg).join('') +
    `</svg>`
  );
}

/** SVG-as-image can't load external resources, which is fine: annotations are pure vector markup. */
export async function rasterizeSvg(svg: string, width: number, height: number): Promise<ImageBitmap> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image(width, height);
    img.src = url;
    await img.decode();
    return await createImageBitmap(img, { resizeWidth: width, resizeHeight: height });
  } finally {
    URL.revokeObjectURL(url);
  }
}
