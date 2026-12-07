import type { Input, VideoSample } from 'mediabunny';
import type { FetchFn } from '../bbb/load';
import { deskshareAt } from '../bbb/timeline';
import type { Recording } from '../bbb/types';
import { ChatRenderer } from './chat';
import { computeLayout, containRect, type Layout, type Rect } from './layout';
import { outputSize, type ExportOptions } from './options';
import { SlideRenderer, type SlideState } from './slides';
import { SequentialFrameReader, decodableVideoTrack, openMedia } from './video';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const BACKGROUND = '#0e0e10';
const SIDEBAR_BACKGROUND = '#18181b';

export interface FrameState {
  t: number;
  slide: SlideState | null;
  deskshareFrame: VideoSample | null;
  webcamFrame: VideoSample | null;
  /** Everything except the webcam: slides or screen share, and chat. */
  backgroundKey: string;
  webcamKey: string;
}

/**
 * Draws one output frame for a given time. Knows nothing about encoding, so
 * the same instance powers both the live preview and the export.
 */
export class Compositor {
  readonly layout: Layout;
  private slides: SlideRenderer;
  private chat: ChatRenderer | null;
  /** The webcam box can be repainted alone only if nothing else overlaps it. */
  private webcamIsolated: boolean;
  private lastCtx: Ctx | null = null;
  private lastBackgroundKey = '';
  private lastWebcamKey = '';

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
    const cam = this.layout.webcam;
    const chat = this.chat ? this.layout.chat : null;
    this.webcamIsolated = !cam || !chat || !intersects(cam, chat);
  }

  static async create(rec: Recording, opts: ExportOptions, fetchFn: FetchFn): Promise<Compositor> {
    const inputs: Input[] = [];
    let webcam: SequentialFrameReader | null = null;
    let webcamAspect: number | null = null;
    let deskshare: SequentialFrameReader | null = null;
    const tolerance = 0.5 / opts.fps;

    if (opts.includeWebcam && rec.media.webcams) {
      const input = openMedia(rec.media.webcams);
      inputs.push(input);
      const track = await decodableVideoTrack(input).catch(() => null);
      if (track) {
        webcam = new SequentialFrameReader(track, tolerance);
        webcamAspect = track.displayWidth / track.displayHeight;
      }
    }
    if (opts.includeDeskshare && rec.media.deskshare && rec.deskshare.length > 0) {
      const input = openMedia(rec.media.deskshare);
      inputs.push(input);
      const track = await decodableVideoTrack(input).catch(() => null);
      if (track) deskshare = new SequentialFrameReader(track, tolerance);
    }

    return new Compositor(rec, opts, inputs, webcam, deskshare, webcamAspect, fetchFn);
  }

  get hasWebcamVideo(): boolean {
    return this.webcam != null;
  }

  /**
   * Resolve everything visible at time t. Advances the video readers, so call
   * it with increasing t during export. Returned video samples stay valid
   * until the next `prepare` call.
   */
  async prepare(t: number): Promise<FrameState> {
    const deskshareFrame =
      this.deskshare && deskshareAt(this.rec, t) ? await this.deskshare.frameAt(t) : null;
    const slide = deskshareFrame ? null : this.slides.stateAt(t);
    const webcamFrame = this.webcam && this.layout.webcam ? await this.webcam.frameAt(t) : null;

    // Keys use the *source* frame timestamps, so a video that holds a frame
    // (or runs at a lower fps than the output) doesn't cause extra encodes.
    const content = deskshareFrame ? `ds${deskshareFrame.timestamp}` : SlideRenderer.key(slide);
    return {
      t,
      slide,
      deskshareFrame,
      webcamFrame,
      backgroundKey: this.chat ? `${content}#${this.chat.key(t)}` : content,
      webcamKey: webcamFrame ? String(webcamFrame.timestamp) : '',
    };
  }

  /** Changes whenever the frame would look different. */
  static key(state: FrameState): string {
    return `${state.backgroundKey}|${state.webcamKey}`;
  }

  /**
   * Draw a prepared frame. When `ctx` still holds the previous frame from this
   * compositor and only the webcam changed, only the webcam box is repainted:
   * redrawing the full frame is the most expensive part of exporting.
   */
  async draw(ctx: Ctx, state: FrameState): Promise<void> {
    const { layout } = this;
    const incremental =
      ctx === this.lastCtx && state.backgroundKey === this.lastBackgroundKey && this.webcamIsolated;

    if (!incremental) {
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, layout.width, layout.height);

      if (layout.sidebar) {
        ctx.fillStyle = SIDEBAR_BACKGROUND;
        ctx.fillRect(layout.sidebar.x, layout.sidebar.y, layout.sidebar.width, layout.sidebar.height);
      }

      if (state.deskshareFrame) drawVideo(ctx, state.deskshareFrame, layout.content);
      else if (state.slide) await this.slides.draw(ctx, layout.content, state.slide);
    }

    if (state.webcamFrame && layout.webcam && (!incremental || state.webcamKey !== this.lastWebcamKey)) {
      ctx.fillStyle = '#000';
      ctx.fillRect(layout.webcam.x, layout.webcam.y, layout.webcam.width, layout.webcam.height);
      drawVideo(ctx, state.webcamFrame, layout.webcam);
    }

    if (!incremental && this.chat && layout.chat) this.chat.draw(ctx, layout.chat, state.t);

    this.lastCtx = ctx;
    this.lastBackgroundKey = state.backgroundKey;
    this.lastWebcamKey = state.webcamKey;
  }

  /** Convenience for one-off frames (preview): full redraw at time t. */
  async render(ctx: Ctx, t: number): Promise<void> {
    this.lastCtx = null;
    await this.draw(ctx, await this.prepare(t));
  }

  async dispose(): Promise<void> {
    this.slides.dispose();
    await this.webcam?.reset();
    await this.deskshare?.reset();
    for (const input of this.inputs) input.dispose();
  }
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

function drawVideo(
  ctx: Ctx,
  frame: { displayWidth: number; displayHeight: number; draw: (c: Ctx, x: number, y: number, w: number, h: number) => void },
  area: Rect,
) {
  const r = containRect(frame.displayWidth, frame.displayHeight, area);
  frame.draw(ctx, r.x, r.y, r.width, r.height);
}
