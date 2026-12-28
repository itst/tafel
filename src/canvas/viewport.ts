import { currentFrame } from "../board/frameIndex";
import { fitArea, fitView, JUMP_MAX_ZOOM, MIN_FIT_WIDTH, NO_INSETS, type Insets } from "./fit";
import { boundsOf, clamp, containsBox, frameBox, isBoxItem, type Box, type FrameItem, type Point, type View } from "../board/model";
import type { Store } from "../board/store";

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4;
const WHEEL_ZOOM_SPEED = 0.005;
const WHEEL_ZOOM_CLAMP = 50;
/** Wheel `deltaY` px per line, for wheels that scroll by lines. */
const WHEEL_LINE_HEIGHT = 16;

/** WebKit's non-standard event for trackpad pinches (and two-finger touches) in Safari. */
type SafariGestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

type ClientPoint = { clientX: number; clientY: number };

/**
 * Which part of the board the canvas shows: zooming, fitting, going to a frame, and turning positions on the screen
 * into positions on the board. It handles the wheel and trackpad pinches itself; `fingersDown` tells it whether
 * fingers are on the canvas, which pinch as pointers instead.
 */
export class Viewport {
  private trackpadPinch?: { zoom: number };
  private coveredEdges: () => Insets = () => NO_INSETS;
  private sidePanel: () => number = () => 0;
  /** The frame last gone to, and the view that showed it. */
  private visited?: { id: string; view: View };

  constructor(
    private readonly store: Store,
    private readonly svg: SVGSVGElement,
    private readonly fingersDown: () => boolean,
  ) {
    svg.addEventListener("wheel", this.onWheel, { passive: false });
    svg.addEventListener("gesturestart", this.onGestureStart);
    svg.addEventListener("gesturechange", this.onGestureChange);
    svg.addEventListener("gestureend", this.onGestureEnd);
    document.addEventListener("gesturestart", (e) => e.preventDefault());
    document.addEventListener("wheel", this.keepPageZoom, { capture: true, passive: false });
  }

  zoomBy(factor: number): void {
    const { clientWidth, clientHeight } = this.svg;
    this.zoomAt({ x: clientWidth / 2, y: clientHeight / 2 }, factor);
  }

  resetZoom(): void {
    this.zoomBy(1 / this.store.view.zoom);
  }

  fitToContent(): void {
    const bounds = boundsOf(this.store.items.filter(isBoxItem).map((item) => (item.kind === "frame" ? frameBox(item) : item)));
    if (!bounds) {
      this.store.setView({ x: 0, y: 0, zoom: 1 });
      return;
    }
    this.fitBox(bounds, 1.5);
  }

  /** Tells fitting which canvas edges floating controls and the side panel cover (its width, 0 when closed), measured when a fit happens. */
  setCovered(edges: () => Insets, sidePanel: () => number): void {
    this.coveredEdges = edges;
    this.sidePanel = sidePanel;
  }

  /**
   * Fits `box` into the canvas, clear of the controls and the side panel floating over it, zoomed to at most `maxZoom`
   * (see `fitArea` for narrow screens) and at least `minZoom`: a box too large for that is shown from its top left.
   * The panel follows a change of the board only in the next frame, so it then fits again if the view is still the same.
   */
  fitBox(box: Box, maxZoom: number, minZoom = MIN_ZOOM): void {
    const fit = (): View | undefined => {
      const { clientWidth, clientHeight } = this.svg;
      const area = fitArea(clientWidth, clientHeight, this.coveredEdges(), this.sidePanel());
      return area.w > 0 && area.h > 0 ? fitView(box, area, minZoom, maxZoom) : undefined;
    };
    const view = fit();
    if (!view) return;
    this.store.setView(view);
    requestAnimationFrame(() => {
      if (!this.isAt(view)) return;
      const settled = fit();
      if (!settled || this.isAt(settled)) return;
      if (this.visited && this.isAt(this.visited.view)) this.visited = { ...this.visited, view: settled };
      this.store.setView(settled);
    });
  }

  /** Moves the view so that `box` is clear of what floats over the canvas, unless it is already; the zoom stays. */
  bringIntoView(box: Box): void {
    const { x, y, zoom } = this.store.view;
    const area = fitArea(this.svg.clientWidth, this.svg.clientHeight, this.coveredEdges(), this.sidePanel());
    const shown = { x: box.x * zoom + x, y: box.y * zoom + y, w: box.w * zoom, h: box.h * zoom };
    if (area.w <= 0 || area.h <= 0 || containsBox(area, shown)) return;
    this.store.setView(fitView(box, area, zoom, zoom));
  }

  private isAt({ x, y, zoom }: View): boolean {
    const { view } = this.store;
    return view.x === x && view.y === y && view.zoom === zoom;
  }

  /** Goes to `frame`, fitted as by `fitBox`; until the view changes, it is the one `frameInView` answers. */
  goToFrame(frame: FrameItem, minZoom = MIN_ZOOM): void {
    this.fitBox(frameBox(frame), JUMP_MAX_ZOOM, minZoom);
    this.visited = { id: frame.id, view: this.store.view };
  }

  /**
   * The id of the frame this person is at: the last one gone to while the view is unchanged, else the one that fills
   * the view (`currentFrame`), which for a short frame beside a large one would be the large one.
   */
  frameInView(): string | undefined {
    const { visited, store } = this;
    if (visited && this.isAt(visited.view) && store.find(visited.id)?.kind === "frame") return visited.id;
    return currentFrame(store.items, this.visibleWorldBox());
  }

  /** The board area, in world coordinates, shown in the canvas beside a panel along its right edge, if enough is left. */
  visibleWorldBox(): Box {
    const { x, y, zoom } = this.store.view;
    const full = this.svg.clientWidth;
    const free = full - this.sidePanel();
    return { x: -x / zoom, y: -y / zoom, w: (free >= MIN_FIT_WIDTH ? free : full) / zoom, h: this.svg.clientHeight / zoom };
  }

  toWorld(e: ClientPoint): Point {
    const rect = this.svg.getBoundingClientRect();
    const { x, y, zoom } = this.store.view;
    return {
      x: (e.clientX - rect.left - x) / zoom,
      y: (e.clientY - rect.top - y) / zoom,
    };
  }

  /** Client coordinates relative to the canvas. */
  toCanvas(p: ClientPoint): Point {
    const rect = this.svg.getBoundingClientRect();
    return { x: p.clientX - rect.left, y: p.clientY - rect.top };
  }

  /** The middle of the canvas, in world coordinates. */
  center(): Point {
    const rect = this.svg.getBoundingClientRect();
    return this.toWorld({
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    });
  }

  private zoomAt(screen: Point, factor: number): void {
    const view = this.store.view;
    const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const ratio = zoom / view.zoom;
    this.store.setView({
      x: screen.x - (screen.x - view.x) * ratio,
      y: screen.y - (screen.y - view.y) * ratio,
      zoom,
    });
  }

  /** Safari reports trackpad pinches as gesture events; fingers on the canvas are handled as pointers instead. */
  private onGestureStart = (e: Event): void => {
    e.preventDefault();
    if (!this.fingersDown()) this.trackpadPinch = { zoom: this.store.view.zoom };
  };

  private onGestureChange = (e: Event): void => {
    e.preventDefault();
    if (!this.trackpadPinch) return;
    const gesture = e as SafariGestureEvent;
    this.zoomAt(this.toCanvas(gesture), (this.trackpadPinch.zoom * gesture.scale) / this.store.view.zoom);
  };

  private onGestureEnd = (e: Event): void => {
    e.preventDefault();
    this.trackpadPinch = undefined;
  };

  /** Trackpad pinches and Ctrl/⌘ + scroll zoom the board; over toolbars and dialogs the browser would zoom the page. */
  private keepPageZoom = (e: WheelEvent): void => {
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_HEIGHT : 1;
    if (e.ctrlKey || e.metaKey) {
      if (this.trackpadPinch) return;
      const rect = this.svg.getBoundingClientRect();
      const delta = clamp(e.deltaY * unit, -WHEEL_ZOOM_CLAMP, WHEEL_ZOOM_CLAMP);
      this.zoomAt({ x: e.clientX - rect.left, y: e.clientY - rect.top }, Math.exp(-delta * WHEEL_ZOOM_SPEED));
      return;
    }
    const view = this.store.view;
    this.store.setView({
      ...view,
      x: view.x - e.deltaX * unit,
      y: view.y - e.deltaY * unit,
    });
  };
}
