import type { Point } from "../board/model";
import type { Overlay, Renderer } from "./render";
import type { Store } from "../board/store";
import type { Viewport } from "./viewport";

/** Screen px within which a dragged edge snaps to another, and a label to its automatic place. */
export const SNAP_DISTANCE = 6;

/**
 * What one pointer does to the board from its press to its release: panning, moving items, drawing a stroke.
 * `Controller` decides which gesture a press starts (`pressGesture`) and tells it what the pointer does; each kind
 * lives in its own module and keeps its own state.
 */
export interface Gesture {
  /** The pointer moved. Called at most once per animation frame, with the latest position. */
  move(e: PointerEvent): void;
  /** Every pointer move as it arrives, before the frame's `move`: for a pen stroke, which keeps each position. */
  sample?(e: PointerEvent): void;
  /** The pointer was lifted: what the gesture leaves on the board. Not called for a gesture that is aborted. */
  finish(): void;
  /** The gesture is over, finished or aborted: gives back what it holds besides a drag in `Store`, which `Controller` ends. */
  stop?(): void;
}

/** What every gesture reaches of the board and its `Controller`. */
export type GestureHost = {
  readonly store: Store;
  readonly renderer: Renderer;
  readonly viewport: Viewport;
  /** Screen px the pressing pointer may move before the press counts as a drag; more for a finger than for a mouse. */
  slop(): number;
  /** What to draw over the board until the gesture ends: guides, a marquee, a draft. Shown with the next drawing. */
  show(overlay: Overlay): void;
  draw(): void;
};

/** World px within which edges snap; Alt turns snapping off. */
export const snapThreshold = ({ store }: GestureHost, e: PointerEvent): number => (e.altKey ? 0 : SNAP_DISTANCE / store.view.zoom);

/** A gesture that changes items only once the pointer has left the drag threshold around `origin`, where it pressed. */
export abstract class Drag implements Gesture {
  protected moved = false;

  constructor(
    protected readonly host: GestureHost,
    protected readonly origin: Point,
  ) {}

  abstract move(e: PointerEvent): void;

  finish(): void {}

  /** How far the pointer has dragged, in world px; undefined while it stays within the drag threshold. */
  protected dragged(e: PointerEvent): Point | undefined {
    const point = this.host.viewport.toWorld(e);
    const delta = { x: point.x - this.origin.x, y: point.y - this.origin.y };
    if (!this.moved) {
      if (Math.hypot(delta.x, delta.y) * this.host.store.view.zoom < this.host.slop()) return undefined;
      this.moved = true;
    }
    return delta;
  }
}
