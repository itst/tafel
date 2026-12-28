import type { Gesture, GestureHost } from "./gesture";
import { expandGroups, unlockedIds } from "../board/groups";
import { boxFromPoints, containsBox, isBoxItem, isLocked, type Box, type Item, type Point } from "../board/model";
import type { Store } from "../board/store";

/** Unlocked box items fully inside `box`, their whole groups, and connectors between such items. */
export function idsInside(items: Item[], box: Box): string[] {
  const contained = items.filter((item) => isBoxItem(item) && !isLocked(item) && containsBox(box, item)).map((item) => item.id);
  const inside = unlockedIds(items, expandGroups(items, contained));
  for (const item of items) {
    if (item.kind === "connector" && !isLocked(item) && inside.has(item.from) && inside.has(item.to)) inside.add(item.id);
  }
  return [...inside];
}

/** Adds item `id` to the selection, or takes it out. */
export function toggleSelected(store: Store, id: string): void {
  const next = new Set(store.selection);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  store.select(next);
}

/**
 * Selects what lies inside the box dragged from `origin`, on top of `keep`. Pressed on an item, as Shift or "Select
 * several" allow, it is a click on that item (`clickTarget`) until the pointer leaves the drag threshold.
 */
export class Marquee implements Gesture {
  constructor(
    private readonly host: GestureHost,
    private readonly origin: Point,
    private readonly keep: ReadonlySet<string>,
    private clickTarget?: string,
  ) {}

  move(e: PointerEvent): void {
    const { host, origin } = this;
    const { store } = host;
    const point = host.viewport.toWorld(e);
    const distance = Math.hypot(point.x - origin.x, point.y - origin.y);
    if (distance * store.view.zoom >= host.slop()) this.clickTarget = undefined;
    const box = boxFromPoints(origin, point);
    host.show({ marquee: box });
    store.select([...this.keep, ...idsInside(store.items, box)]);
  }

  finish(): void {
    if (!this.clickTarget) return;
    this.host.store.select(this.keep);
    toggleSelected(this.host.store, this.clickTarget);
  }
}
