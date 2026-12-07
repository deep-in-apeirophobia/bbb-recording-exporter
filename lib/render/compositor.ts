import type { Input } from 'mediabunny';
import type { FetchFn } from '../bbb/load';
import { deskshareAt } from '../bbb/timeline';
import type { Recording } from '../bbb/types';
import { ChatRenderer } from './chat';
import { computeLayout, containRect, type Layout, type Rect } from './layout';
import { outputSize, type ExportOptions } from './options';
import { SlideRenderer } from './slides';
import { SequentialFrameReader, decodableVideoTrack, openMedia } from './video';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const BACKGROUND = '#0e0e10';
const SIDEBAR_BACKGROUND = '#18181b';

/**
 * Draws one output frame for a given time. Knows nothing about encoding, so
 * the same instance powers both the live preview and the export.
 */
export class Compositor {
  readonly layout: Layout;
  private slides: SlideRenderer;
  private chat: ChatRenderer | null;

  private constructor(
    private readonly rec: Recording,
    private readonly opts: ExportOptions,
    private readonly inputs: Input[],
    private readonly webcam: SequentialFrameReader | null,
    private readonly deskshare: SequentialFrameReader | null,
    webcamAspect: number | null,
    fetchFn: FetchFn,
  ) {
    const { width, height } = outputSize(opts);
    this.layout = computeLayout({ ...opts, width, height, webcamAspect });
    this.slides = new SlideRenderer(rec, { annotations: opts.includeAnnotations, cursor: opts.includeCursor }, fetchFn);
    this.chat =
      opts.includeChat && this.layout.chat && rec.chat.length > 0
        ? new ChatRenderer(rec.chat, {
            style: opts.chatStyle,
            lifetime: opts.chatLifetime,
            fontSize: Math.round((height / 36) * opts.chatFontScale),
          })
        : null;
  }

  static async create(rec: Recording, opts: ExportOptions, fetchFn: FetchFn): Promise<Compositor> {
    const inputs: Input[] = [];
    let webcam: SequentialFrameReader | null = null;
    let webcamAspect: number | null = null;
    let deskshare: SequentialFrameReader | null = null;

    if (opts.includeWebcam && rec.media.webcams) {
      const input = openMedia(rec.media.webcams);
      inputs.push(input);
      const track = await decodableVideoTrack(input).catch(() => null);
      if (track) {
        webcam = new SequentialFrameReader(track);
        webcamAspect = track.displayWidth / track.displayHeight;
      }
    }
    if (opts.includeDeskshare && rec.media.deskshare && rec.deskshare.length > 0) {
      const input = openMedia(rec.media.deskshare);
      inputs.push(input);
      const track = await decodableVideoTrack(input).catch(() => null);
      if (track) deskshare = new SequentialFrameReader(track);
    }

    return new Compositor(rec, opts, inputs, webcam, deskshare, webcamAspect, fetchFn);
  }

  get hasWebcamVideo(): boolean {
    return this.webcam != null;
  }

  private deskshareActive(t: number): boolean {
    return this.deskshare != null && deskshareAt(this.rec, t) != null;
  }

  /**
   * A string that changes whenever the frame at t would look different.
   * Frames with moving video always get a unique key.
   */
  keyAt(t: number): string {
    const parts: string[] = [];
    if (this.deskshareActive(t) || this.webcam) parts.push(`v${t}`);
    else parts.push(SlideRenderer.key(this.slides.stateAt(t)));
    if (this.chat) parts.push(this.chat.key(t));
    return parts.join('#');
  }

  async draw(ctx: Ctx, t: number): Promise<void> {
    const { layout } = this;
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, layout.width, layout.height);

    if (layout.sidebar) {
      ctx.fillStyle = SIDEBAR_BACKGROUND;
      ctx.fillRect(layout.sidebar.x, layout.sidebar.y, layout.sidebar.width, layout.sidebar.height);
    }

    if (this.deskshareActive(t)) {
      const frame = await this.deskshare!.frameAt(t);
      if (frame) drawVideo(ctx, frame, layout.content);
    } else {
      const state = this.slides.stateAt(t);
      if (state) await this.slides.draw(ctx, layout.content, state);
    }

    if (this.webcam && layout.webcam) {
      const frame = await this.webcam.frameAt(t);
      if (frame) {
        ctx.fillStyle = '#000';
        ctx.fillRect(layout.webcam.x, layout.webcam.y, layout.webcam.width, layout.webcam.height);
        drawVideo(ctx, frame, layout.webcam);
      }
    }

    if (this.chat && layout.chat) this.chat.draw(ctx, layout.chat, t);
  }

  async dispose(): Promise<void> {
    this.slides.dispose();
    await this.webcam?.reset();
    await this.deskshare?.reset();
    for (const input of this.inputs) input.dispose();
  }
}

function drawVideo(
  ctx: Ctx,
  frame: { displayWidth: number; displayHeight: number; draw: (c: Ctx, x: number, y: number, w: number, h: number) => void },
  area: Rect,
) {
  const r = containRect(frame.displayWidth, frame.displayHeight, area);
  frame.draw(ctx, r.x, r.y, r.width, r.height);
}
