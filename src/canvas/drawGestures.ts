import type { Gesture, GestureHost } from "./gesture";
import {
  boundsOf,
  boxFromPoints,
  createConnector,
  newId,
  type BoxItem,
  type ConnectorEnds,
  type ConnectorRoute,
  type CreatableKind,
  type InkItem,
  type Item,
  type Point,
} from "../board/model";
import { pathFromPoints } from "./svg";
import { addStrokePoint } from "./touch";

const INK_WIDTH = 3;
/** Screen px between kept points of a pen stroke. */
const STROKE_MIN_STEP = 1;

/** Adds items in front of the rest, unless the board would exceed its limits; says whether it did. */
type Add = (items: Item[]) => boolean;

/** Drags out the box of a new item of `kind`; `create` makes the item of what was dragged, or of a mere click. */
export class Create implements Gesture {
  private current: Point;

  constructor(
    private readonly host: GestureHost,
    private readonly kind: CreatableKind,
    private readonly origin: Point,
    private readonly create: (kind: CreatableKind, origin: Point, current: Point) => void,
  ) {
    this.current = origin;
  }

  move(e: PointerEvent): void {
    const { host, kind, origin } = this;
    this.current = host.viewport.toWorld(e);
    host.show({ draftBox: { kind, box: boxFromPoints(origin, this.current) } });
    host.draw();
  }

  finish(): void {
    this.create(this.kind, this.origin, this.current);
  }
}

/** A pen stroke: every position the pointer reports becomes a point of it, and lifting the pointer adds it to the board. */
export class Ink implements Gesture {
  private readonly points: Point[];

  constructor(
    private readonly host: GestureHost,
    start: Point,
    private readonly color: string,
    private readonly add: Add,
  ) {
    this.points = [start];
  }

  /**
   * Adds every position the browser sampled since the last event (Apple Pencil reports up to 240 per second, but
   * events arrive once per frame), skipping points less than `STROKE_MIN_STEP` screen px apart.
   */
  sample(e: PointerEvent): void {
    const { viewport, store } = this.host;
    const coalesced = e.getCoalescedEvents?.() ?? [];
    const minStep = STROKE_MIN_STEP / store.view.zoom;
    for (const sample of coalesced.length > 0 ? coalesced : [e]) addStrokePoint(this.points, viewport.toWorld(sample), minStep);
  }

  move(): void {
    this.host.show({ draftInk: { points: this.points, color: this.color, width: INK_WIDTH } });
    this.host.draw();
  }

  finish(): void {
    const { points } = this;
    const padding = INK_WIDTH;
    const bounds = boundsOf(points.map((p) => ({ ...p, w: 0, h: 0 })))!;
    const x = bounds.x - padding;
    const y = bounds.y - padding;
    const w = bounds.w + padding * 2;
    const h = bounds.h + padding * 2;
    const ink: InkItem = {
      id: newId(),
      kind: "ink",
      x,
      y,
      w,
      h,
      vw: w,
      vh: h,
      path: pathFromPoints(points.map((p) => ({ x: p.x - x, y: p.y - y }))),
      color: this.color,
      width: INK_WIDTH,
    };
    this.add([ink]);
  }
}

/** Draws a connector from the item `from` to the one the pointer is over (`itemUnder`) when it lifts, if any. */
export class Connect implements Gesture {
  private target?: BoxItem;

  constructor(
    private readonly host: GestureHost,
    private readonly from: BoxItem,
    private readonly look: { route: ConnectorRoute; ends: ConnectorEnds },
    private readonly itemUnder: (e: PointerEvent, exclude: string) => BoxItem | undefined,
    private readonly add: Add,
  ) {}

  move(e: PointerEvent): void {
    const { host, from } = this;
    this.target = this.itemUnder(e, from.id);
    host.show({ draftConnector: { from, to: host.viewport.toWorld(e) }, highlight: this.target });
    host.draw();
  }

  finish(): void {
    const { from, target, look } = this;
    if (target) this.add([createConnector(from.id, target.id, look.route, look.ends)]);
  }
}
