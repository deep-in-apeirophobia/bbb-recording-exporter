/** Times are in seconds from the start of the recording. */

export type ViewBox = { x: number; y: number; width: number; height: number };

export interface SlideImage {
  /** `id` attribute of the `<image>` in shapes.svg, e.g. `image3`. */
  id: string;
  /** Absolute URL of the slide bitmap. */
  url: string;
  in: number;
  out: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** BBB inserts a placeholder image while a screen share is running. */
  isDeskshare: boolean;
}

export interface Shape {
  /** Element id, unique per recorded version of a shape. */
  id: string;
  /** Logical shape id. A shape drawn in steps is recorded as several versions with the same `shapeId`. */
  shapeId: string;
  timestamp: number;
  /** When the shape was undone/cleared; `Infinity` if never. */
  undo: number;
  /** Serialized SVG markup of the shape, already made visible. */
  svg: string;
}

export interface PanZoomEvent {
  timestamp: number;
  viewBox: ViewBox;
}

export interface CursorEvent {
  timestamp: number;
  /** Fraction of the slide width/height. Negative means hidden. */
  x: number;
  y: number;
}

export interface DeskshareEvent {
  start: number;
  stop: number;
  width: number;
  height: number;
}

export interface ChatMessage {
  time: number;
  /** When the message was cleared from the chat; `Infinity` if never. */
  out: number;
  name: string;
  message: string;
  senderId?: string;
}

export interface RecordingMedia {
  /** Webcam(s) + audio. Always present in presentation recordings, video track optional. */
  webcams?: string;
  /** Audio-only fallback used by some older recordings without webcams.webm. */
  audio?: string;
  /** Screen share video, on the same timeline as the recording. */
  deskshare?: string;
}

export interface Recording {
  id: string;
  /** e.g. `https://bbb.example.com/presentation/<id>/` (always ends with `/`). */
  baseUrl: string;
  name: string;
  /** Seconds. */
  duration: number;
  /** Native coordinate space of shapes.svg (its root viewBox). */
  canvasSize: { width: number; height: number };
  slides: SlideImage[];
  /** Shapes keyed by slide image id, sorted by timestamp. */
  shapes: Map<string, Shape[]>;
  panzooms: PanZoomEvent[];
  cursor: CursorEvent[];
  deskshare: DeskshareEvent[];
  chat: ChatMessage[];
  media: RecordingMedia;
}
