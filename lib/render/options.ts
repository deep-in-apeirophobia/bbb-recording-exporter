export type WebcamPosition = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left' | 'side';
export type ChatStyle = 'overlay' | 'sidebar';
export type Side = 'left' | 'right';
export type OutputFormat = 'mp4' | 'webm';

export interface ExportOptions {
  /** Feature 2: embed the presenter's webcam. Off = slides + audio only (feature 1). */
  includeWebcam: boolean;
  webcamPosition: WebcamPosition;
  /** Picture-in-picture width as a fraction of the output width. */
  webcamSize: number;

  /** Feature 3: Twitch-style chat overlay. */
  includeChat: boolean;
  chatStyle: ChatStyle;
  /** Side for the chat overlay and for the sidebar column. */
  side: Side;
  /** Seconds a message stays on screen in overlay mode. 0 = until pushed out. */
  chatLifetime: number;
  chatFontScale: number;

  includeAnnotations: boolean;
  includeCursor: boolean;
  includeDeskshare: boolean;

  height: 720 | 1080;
  fps: number;
  format: OutputFormat;
}

export const DEFAULT_OPTIONS: ExportOptions = {
  includeWebcam: false,
  webcamPosition: 'bottom-right',
  webcamSize: 0.22,
  includeChat: false,
  chatStyle: 'overlay',
  side: 'left',
  chatLifetime: 20,
  chatFontScale: 1,
  includeAnnotations: true,
  includeCursor: true,
  includeDeskshare: true,
  height: 720,
  fps: 15,
  format: 'mp4',
};

export function outputSize(opts: Pick<ExportOptions, 'height'>): { width: number; height: number } {
  const height = opts.height;
  // 16:9, rounded to an even number for H.264.
  const width = Math.round((height * 16) / 9 / 2) * 2;
  return { width, height };
}
