import { scaleItems } from "../board/arrange";
import { Drag, snapThreshold, type GestureHost } from "./gesture";
import { unlockedIds } from "../board/groups";
import { boundsOf, center, isBoxItem, isLocked, keepsAspect, type Box, type BoxItem, type Item, type Point } from "../board/model";
import { changedBoxes, moveItems, updateItems, withFrameContents } from "../board/ops";
import type { Renderer } from "./render";
import { outerBox, snapTurn, turnedAngle } from "../board/rotation";
import { nearestFraction, pointAtFraction } from "../connectors/route";
import { isCorner, resizeBox, resizeKeepingAspect, resizeTurned, snapBox, SnapTargets, type ResizeEdges } from "./snap";

/** The room every box item takes up except those in `excluded`: what a dragged item can snap to. */
const targetsExcept = (items: Item[], excluded: ReadonlySet<string>): SnapTargets =>
  new SnapTargets(items.filter((item): item is BoxItem => isBoxItem(item) && !excluded.has(item.id)).map(outerBox));

/** What a press that does not become a drag does to the selection instead (see `pressItem`). */
type Taps = {
  collapseTo?: string[];
  /** In "Select several", a tap on a selected item removes it; dragging it moves the selection. */
  deselectOnTap?: string[];
};

/** Moves the unlocked selection, with what its frames hold, snapping its bounds to the other items. */
export class Move extends Drag {
  private readonly base: Item[];
  private readonly ids: ReadonlySet<string>;
  private readonly bounds?: Box;
  private readonly targets: SnapTargets;

  constructor(
    host: GestureHost,
    origin: Point,
    private readonly taps: Taps,
  ) {
    super(host, origin);
    const { items, selection } = host.store;
    this.base = items;
    this.ids = withFrameContents(items, unlockedIds(items, selection));
    this.bounds = boundsOf(items.filter((item): item is BoxItem => isBoxItem(item) && this.ids.has(item.id)));
    this.targets = targetsExcept(items, this.ids);
  }

  move(e: PointerEvent): void {
    const delta = this.dragged(e);
    if (!delta) return;
    let { x: dx, y: dy } = delta;
    this.host.show({});
    const { bounds } = this;
    if (bounds) {
      const moved = { ...bounds, x: bounds.x + dx, y: bounds.y + dy };
      const snapped = snapBox(moved, this.targets, snapThreshold(this.host, e), "move");
      dx = snapped.box.x - bounds.x;
      dy = snapped.box.y - bounds.y;
      this.host.show({ guides: snapped.guides, spacings: snapped.spacings });
    }
    this.host.store.dragTo(changedBoxes(this.base, moveItems(this.base, this.ids, dx, dy)));
  }

  finish(): void {
    if (this.moved) return;
    const { store } = this.host;
    const { collapseTo, deselectOnTap } = this.taps;
    if (collapseTo) store.select(collapseTo);
    if (deselectOnTap) {
      const removed = new Set(deselectOnTap);
      store.select([...store.selection].filter((id) => !removed.has(id)));
    }
  }
}

/**
 * Resizes the selection by `edges`: a single unit on its own, several scaled together with their frames' contents.
 * Corners keep the aspect ratio of images, icons and of several items resized together.
 */
export class Resize extends Drag {
  private readonly base: Item[];
  private readonly single?: BoxItem;
  private readonly ids: ReadonlySet<string>;
  private readonly targets: SnapTargets;

  constructor(
    host: GestureHost,
    origin: Point,
    units: BoxItem[],
    private readonly bounds: Box,
    private readonly edges: ResizeEdges,
  ) {
    super(host, origin);
    const { items, selection } = host.store;
    this.base = items;
    this.ids = selection;
    this.single = units.length === 1 ? units[0] : undefined;
    const resized = this.single ? new Set([this.single.id]) : withFrameContents(items, new Set(units.map((unit) => unit.id)));
    this.targets = targetsExcept(items, resized);
  }

  move(e: PointerEvent): void {
    const delta = this.dragged(e);
    if (!delta) return;
    const { single, bounds, edges, targets } = this;
    const { store } = this.host;
    const threshold = snapThreshold(this.host, e);
    const keepAspect = isCorner(edges) && (!single || keepsAspect(single));
    if (single?.angle) return store.dragTo(new Map([[single.id, resizeTurned(single, edges, delta.x, delta.y, keepAspect)]]));
    const snapped = keepAspect
      ? resizeKeepingAspect(bounds, edges, delta.x, delta.y, targets, threshold)
      : snapBox(resizeBox(bounds, edges, delta.x, delta.y), targets, threshold, edges);
    const box = keepAspect ? snapped.box : resizeBox(snapped.box, edges, 0, 0);
    this.host.show({ guides: snapped.guides });
    store.dragTo(single ? new Map([[single.id, box]]) : changedBoxes(this.base, scaleItems(this.base, this.ids, bounds, box)));
  }
}

/**
 * Turns one item with its round handle around its middle; `item` is as it was when the handle was grabbed at
 * `origin`. Shift goes in even steps, Alt turns snapping off.
 */
export class Turn extends Drag {
  constructor(
    host: GestureHost,
    origin: Point,
    private readonly item: BoxItem,
    private readonly tolerance: number,
  ) {
    super(host, origin);
  }

  move(e: PointerEvent): void {
    if (!this.dragged(e)) return;
    const { item, origin, tolerance, host } = this;
    const turned = turnedAngle(item.angle ?? 0, center(item), origin, host.viewport.toWorld(e));
    const { angle, snapped } = snapTurn(turned, { even: e.shiftKey, free: e.altKey, tolerance });
    host.show({ turn: { id: item.id, snapped } });
    host.store.turnTo(item.id, angle);
  }
}

/** The `labelAt` for a label of connector `id` put at `point`; undefined within `threshold` of its automatic position. */
export function labelAtPoint(renderer: Renderer, id: string, point: Point, threshold: number): number | undefined {
  const place = renderer.labelPlace(id);
  if (!place) return undefined;
  const at = nearestFraction(place.points, point);
  const spot = pointAtFraction(place.points, at);
  const near = Math.hypot(spot.x - place.automatic.x, spot.y - place.automatic.y) < threshold;
  return near ? undefined : Math.round(at * 10_000) / 10_000;
}

/**
 * Drags the label of connector `id` along the connector; `grab` leads from the pointer to the label's middle. The
 * renderer previews the place, and only the drop stores it.
 */
export class LabelDrag extends Drag {
  private labelAt?: number;

  constructor(
    host: GestureHost,
    origin: Point,
    private readonly id: string,
    private readonly grab: Point,
  ) {
    super(host, origin);
  }

  move(e: PointerEvent): void {
    if (!this.dragged(e)) return;
    const { host, grab } = this;
    const point = host.viewport.toWorld(e);
    this.labelAt = labelAtPoint(host.renderer, this.id, { x: point.x + grab.x, y: point.y + grab.y }, snapThreshold(host, e));
    host.renderer.previewLabel(this.id, this.labelAt);
  }

  finish(): void {
    if (!this.moved) return;
    const { store } = this.host;
    const { id, labelAt } = this;
    const item = store.find(id);
    if (item?.kind !== "connector" || isLocked(item) || item.labelAt === labelAt) return;
    const { labelAt: _previous, ...rest } = item;
    store.commit(updateItems(store.items, new Set([id]), () => (labelAt === undefined ? rest : { ...rest, labelAt })));
  }

  stop(): void {
    this.host.renderer.endLabelPreview();
  }
}
