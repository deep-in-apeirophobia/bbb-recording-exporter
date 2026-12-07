import { visibleChatIndexes } from '../bbb/timeline';
import type { ChatMessage } from '../bbb/types';
import type { Rect } from './layout';
import type { ChatStyle } from './options';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const NAME_COLORS = [
  '#ff7f50', '#9acd32', '#1e90ff', '#ff69b4', '#daa520', '#00ff7f', '#b388ff',
  '#5f9ea0', '#ff4500', '#2e8b57', '#d2691e', '#8a2be2', '#00bfff', '#f4a261',
];

export function nameColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return NAME_COLORS[Math.abs(h) % NAME_COLORS.length]!;
}

const FADE_IN = 0.25;
const FADE_OUT = 1;
const MAX_MESSAGES = 30;

export interface ChatRendererOptions {
  style: ChatStyle;
  /** Seconds; 0 = never expire. Ignored in sidebar style. */
  lifetime: number;
  fontSize: number;
}

interface Wrapped {
  lines: { name?: string; text: string }[];
}

/**
 * Twitch-style chat: newest message at the bottom, older ones pushed up and
 * clipped at the top. In overlay style each message is a translucent bubble
 * that fades out after `lifetime` seconds.
 */
export class ChatRenderer {
  private wrapCache = new Map<string, Wrapped>();

  constructor(
    private readonly chat: readonly ChatMessage[],
    private readonly opts: ChatRendererOptions,
  ) {}

  private get lifetime(): number {
    return this.opts.style === 'sidebar' ? 0 : this.opts.lifetime;
  }

  private alpha(m: ChatMessage, t: number): number {
    if (this.opts.style === 'sidebar') return 1;
    const age = t - m.time;
    let a = Math.min(1, age / FADE_IN);
    if (this.lifetime > 0) a = Math.min(a, (this.lifetime - age) / FADE_OUT);
    return Math.max(0, Math.min(1, a));
  }

  /** Changes whenever the rendered chat would look different. */
  key(t: number): string {
    const idx = visibleChatIndexes(this.chat, t, this.lifetime, MAX_MESSAGES);
    return idx.map((i) => `${i}:${Math.round(this.alpha(this.chat[i]!, t) * 10)}`).join(',');
  }

  draw(ctx: Ctx, rect: Rect, t: number): void {
    const idx = visibleChatIndexes(this.chat, t, this.lifetime, MAX_MESSAGES);
    if (idx.length === 0 || rect.height <= 0) return;

    const fs = this.opts.fontSize;
    const lineH = Math.round(fs * 1.3);
    const padX = Math.round(fs * 0.5);
    const padY = Math.round(fs * 0.3);
    const gap = Math.round(fs * 0.35);
    const bubbles = this.opts.style === 'overlay';
    const textW = rect.width - 2 * padX;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    ctx.textBaseline = 'top';

    let bottom = rect.y + rect.height;
    for (let k = idx.length - 1; k >= 0 && bottom > rect.y; k--) {
      const m = this.chat[idx[k]!]!;
      const wrapped = this.wrap(ctx, idx[k]!, m, textW);
      const h = wrapped.lines.length * lineH + 2 * padY;
      const top = bottom - h;
      const a = this.alpha(m, t);
      if (a > 0) {
        ctx.globalAlpha = a;
        if (bubbles) {
          ctx.fillStyle = 'rgba(14, 14, 16, 0.72)';
          roundRect(ctx, rect.x, top, measureBubbleWidth(ctx, wrapped, fs) + 2 * padX, h, Math.round(fs * 0.4));
          ctx.fill();
        }
        let y = top + padY;
        for (const line of wrapped.lines) {
          let x = rect.x + padX;
          if (line.name) {
            ctx.font = boldFont(fs);
            ctx.fillStyle = nameColor(m.name);
            ctx.fillText(line.name, x, y);
            x += ctx.measureText(line.name).width;
          }
          ctx.font = font(fs);
          ctx.fillStyle = '#efeff1';
          ctx.fillText(line.text, x, y);
          y += lineH;
        }
      }
      bottom = top - gap;
    }
    ctx.restore();
  }

  private wrap(ctx: Ctx, index: number, m: ChatMessage, maxWidth: number): Wrapped {
    const cacheKey = `${index}|${Math.round(maxWidth)}|${this.opts.fontSize}`;
    const cached = this.wrapCache.get(cacheKey);
    if (cached) return cached;

    const fs = this.opts.fontSize;
    const namePart = `${m.name}: `;
    ctx.font = boldFont(fs);
    const nameW = Math.min(ctx.measureText(namePart).width, maxWidth * 0.6);
    ctx.font = font(fs);

    const lines: Wrapped['lines'] = [];
    let current = '';
    let available = maxWidth - nameW;
    const push = () => {
      lines.push(lines.length === 0 ? { name: namePart, text: current } : { text: current });
      current = '';
      available = maxWidth;
    };

    for (const paragraph of m.message.split('\n')) {
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const candidate = current ? `${current} ${word}` : word;
        if (ctx.measureText(candidate).width <= available) {
          current = candidate;
          continue;
        }
        if (current) push();
        // Break words that are longer than a whole line (e.g. URLs).
        let rest = word;
        while (ctx.measureText(rest).width > available) {
          let cut = rest.length - 1;
          while (cut > 1 && ctx.measureText(rest.slice(0, cut)).width > available) cut--;
          current = rest.slice(0, cut);
          push();
          rest = rest.slice(cut);
        }
        current = rest;
      }
      push();
    }
    if (lines.length === 0) lines.push({ name: namePart, text: '' });

    const result = { lines };
    this.wrapCache.set(cacheKey, result);
    return result;
  }
}

function measureBubbleWidth(ctx: Ctx, wrapped: Wrapped, fs: number): number {
  let max = 0;
  for (const line of wrapped.lines) {
    let w = 0;
    if (line.name) {
      ctx.font = boldFont(fs);
      w += ctx.measureText(line.name).width;
    }
    ctx.font = font(fs);
    w += ctx.measureText(line.text).width;
    max = Math.max(max, w);
  }
  return max;
}

function font(size: number) {
  return `${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
}
function boldFont(size: number) {
  return `600 ${font(size)}`;
}

export function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
