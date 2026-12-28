import type { Gesture, GestureHost } from "./gesture";
import { Marquee, toggleSelected } from "./marquee";
import type { Point, View } from "../board/model";
import { LONG_PRESS_MS, pinchView } from "./touch";
import { MAX_ZOOM, MIN_ZOOM } from "./viewport";

/** World px across, at zoom 1, of the square that shows a long press has turned into a marquee. */
const LONG_PRESS_CUE = 24;

type ClientPoint = { clientX: number; clientY: number };

/** Moves the view with the pointer: the middle mouse button, or any drag while Space is held. */
export class Pan implements Gesture {
  private readonly view: View;

  constructor(
    private readonly host: GestureHost,
    private readonly start: ClientPoint,
  ) {
    this.view = host.store.view;
  }

  move(e: PointerEvent): void {
    const { view, start } = this;
    this.host.store.setView({ ...view, x: view.x + e.clientX - start.clientX, y: view.y + e.clientY - start.clientY });
  }

  finish(): void {}
}

/** What a finger's gesture needs of "Select several", and how it hands the pointer to another gesture. */
export type TouchHost = GestureHost & {
  selectingSeveral(): boolean;
  stopSelectingSeveral(): void;
  /** Puts `next` in place of `current`, if that is still the gesture under way; says whether it was. */
  become(current: Gesture, next: Gesture): boolean;
};

/**
 * A finger on the board: it pans once it has moved past the drag threshold, and is a tap if it never does, which
 * selects `clickTarget` or nothing. With `longPress`, resting on empty canvas turns it into a marquee, so dragging
 * from there selects as a mouse drag would.
 */
export class TouchPan implements Gesture {
  private readonly view: View;
  private moved = false;
  private readonly longPress?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly host: TouchHost,
    private readonly start: ClientPoint,
    private readonly origin: Point,
    private readonly clickTarget: string | undefined,
    longPress: boolean,
  ) {
    this.view = host.store.view;
    if (longPress) this.longPress = setTimeout(() => this.startMarquee(), LONG_PRESS_MS);
  }

  move(e: PointerEvent): void {
    const { view, start, host } = this;
    const dx = e.clientX - start.clientX;
    const dy = e.clientY - start.clientY;
    if (!this.moved) {
      if (Math.hypot(dx, dy) < host.slop()) return;
      this.moved = true;
      clearTimeout(this.longPress);
    }
    host.store.setView({ ...view, x: view.x + dx, y: view.y + dy });
  }

  finish(): void {
    if (this.moved) return;
    const { host, clickTarget } = this;
    if (!host.selectingSeveral()) host.store.select(clickTarget ? [clickTarget] : []);
    else if (clickTarget) toggleSelected(host.store, clickTarget);
    else host.stopSelectingSeveral();
  }

  stop(): void {
    clearTimeout(this.longPress);
  }

  private startMarquee(): void {
    const { host, origin } = this;
    if (this.moved) return;
    const several = host.selectingSeveral();
    const keep = several ? host.store.selection : new Set<string>();
    if (!host.become(this, new Marquee(host, origin, keep))) return;
    if (!several) host.store.select([]);
    const cue = LONG_PRESS_CUE / host.store.view.zoom;
    host.show({ marquee: { x: origin.x - cue / 2, y: origin.y - cue / 2, w: cue, h: cue } });
    host.draw();
  }
}

/**
 * Two fingers pan and zoom the view. It follows the fingers by their pointer ids in `touches`, which `Controller`
 * keeps current, and ends when one of them lifts.
 */
export class Pinch implements Gesture {
  private readonly ids: [number, number];
  private readonly from: [Point, Point];
  private readonly view: View;

  constructor(
    private readonly host: GestureHost,
    private readonly touches: ReadonlyMap<number, ClientPoint>,
  ) {
    const [[a, first], [b, second]] = [...touches];
    this.ids = [a, b];
    this.from = [host.viewport.toCanvas(first), host.viewport.toCanvas(second)];
    this.view = host.store.view;
  }

  /** Whether the pointer is one of the two fingers. */
  has(pointerId: number): boolean {
    return this.ids.includes(pointerId);
  }

  move(): void {
    const { host } = this;
    const [a, b] = this.ids.map((id) => this.touches.get(id));
    if (!a || !b) return;
    const to: [Point, Point] = [host.viewport.toCanvas(a), host.viewport.toCanvas(b)];
    host.store.setView(pinchView(this.view, this.from, to, MIN_ZOOM, MAX_ZOOM));
  }

  finish(): void {}
}
