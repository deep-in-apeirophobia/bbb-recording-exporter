import type { ExportOptions } from './options';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Layout {
  width: number;
  height: number;
  /** Where slides / screen share are drawn. */
  content: Rect;
  webcam: Rect | null;
  chat: Rect | null;
  /** Sidebar column background, if any. */
  sidebar: Rect | null;
}

export type LayoutInput = Pick<
  ExportOptions,
  'includeWebcam' | 'webcamPosition' | 'webcamSize' | 'includeChat' | 'chatStyle' | 'side'
> & {
  width: number;
  height: number;
  /** Width / height of the webcam video; null if the recording has no webcam video. */
  webcamAspect: number | null;
};

const SIDEBAR_FRACTION = 0.25;

export function computeLayout(input: LayoutInput): Layout {
  const { width: W, height: H } = input;
  const margin = Math.round(H * 0.02);
  const hasWebcam = input.includeWebcam && input.webcamAspect != null;
  const webcamAspect = input.webcamAspect ?? 4 / 3;
  const webcamInSidebar = hasWebcam && input.webcamPosition === 'side';
  const chatInSidebar = input.includeChat && input.chatStyle === 'sidebar';

  let content: Rect = { x: 0, y: 0, width: W, height: H };
  let sidebar: Rect | null = null;
  let webcam: Rect | null = null;
  let chat: Rect | null = null;

  if (webcamInSidebar || chatInSidebar) {
    const colW = Math.round(W * SIDEBAR_FRACTION);
    const colX = input.side === 'left' ? 0 : W - colW;
    sidebar = { x: colX, y: 0, width: colW, height: H };
    content = { x: input.side === 'left' ? colW : 0, y: 0, width: W - colW, height: H };

    let y = 0;
    if (webcamInSidebar) {
      const camH = Math.min(Math.round(colW / webcamAspect), chatInSidebar ? Math.round(H * 0.5) : H);
      webcam = { x: colX, y: 0, width: colW, height: camH };
      y = camH;
    }
    if (chatInSidebar) {
      chat = { x: colX + margin, y: y + margin, width: colW - 2 * margin, height: H - y - 2 * margin };
    }
  }

  if (hasWebcam && !webcamInSidebar) {
    const camW = Math.round(W * input.webcamSize);
    const camH = Math.round(camW / webcamAspect);
    const pos = input.webcamPosition;
    const x = pos.endsWith('left') ? content.x + margin : content.x + content.width - camW - margin;
    const y = pos.startsWith('top') ? content.y + margin : content.y + content.height - camH - margin;
    webcam = { x, y, width: camW, height: camH };
  }

  if (input.includeChat && !chatInSidebar) {
    const chatW = Math.round(Math.min(content.width * 0.32, H * 0.6));
    const x = input.side === 'left' ? content.x + margin : content.x + content.width - chatW - margin;
    let bottom = content.y + content.height - margin;
    // Don't put the chat underneath a picture-in-picture webcam in the same bottom corner.
    if (webcam && !webcamInSidebar && overlapsX(webcam, x, chatW) && webcam.y > content.height / 2) {
      bottom = webcam.y - margin;
    }
    const top = content.y + Math.round(content.height * 0.3);
    chat = { x, y: top, width: chatW, height: Math.max(0, bottom - top) };
  }

  return { width: W, height: H, content, webcam, chat, sidebar };
}

function overlapsX(r: Rect, x: number, w: number): boolean {
  return r.x < x + w && x < r.x + r.width;
}

/** Fit a `srcW × srcH` box inside `dst`, centered, preserving aspect ratio. */
export function containRect(srcW: number, srcH: number, dst: Rect): Rect {
  const scale = Math.min(dst.width / srcW, dst.height / srcH);
  const width = srcW * scale;
  const height = srcH * scale;
  return { x: dst.x + (dst.width - width) / 2, y: dst.y + (dst.height - height) / 2, width, height };
}
