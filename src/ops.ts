import { containsBox, isBoxItem, isLocked, newId, type Box, type BoxItem, type Item } from "./model";

export function updateItems(items: Item[], ids: ReadonlySet<string>, patch: (item: Item) => Item): Item[] {
  return items.map((item) => (ids.has(item.id) ? patch(item) : item));
}

/** Removes the given items plus every connector attached to a removed item. */
export function removeItems(items: Item[], ids: ReadonlySet<string>): Item[] {
  return items.filter(
    (item) => !ids.has(item.id) && !(item.kind === "connector" && (ids.has(item.from) || ids.has(item.to))),
  );
}

export function moveItems(items: Item[], ids: ReadonlySet<string>, dx: number, dy: number): Item[] {
  return updateItems(items, ids, (item) => (isBoxItem(item) ? { ...item, x: item.x + dx, y: item.y + dy } : item));
}

export const boxOf = ({ x, y, w, h }: Box): Box => ({ x, y, w, h });

export const sameBox = (a: Box, b: Box): boolean => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** The boxes of the items in `next` that differ from `base`, the same items in the same order. */
export function changedBoxes(base: Item[], next: Item[]): Map<string, Box> {
  const boxes = new Map<string, Box>();
  next.forEach((item, index) => {
    if (item !== base[index] && isBoxItem(item)) boxes.set(item.id, boxOf(item));
  });
  return boxes;
}

/** Gives the unlocked box items named in `boxes` their new box. Returns `items` itself when nothing changes. */
export function withBoxes(items: Item[], boxes: ReadonlyMap<string, Box>): Item[] {
  let changed = false;
  const next = items.map((item) => {
    const box = boxes.get(item.id);
    if (!box || !isBoxItem(item) || isLocked(item)) return item;
    if (sameBox(item, box)) return item;
    changed = true;
    return { ...item, ...box };
  });
  return changed ? next : items;
}

/** Expands a selection with all unlocked items lying fully inside selected frames. */
export function withFrameContents(items: Item[], ids: ReadonlySet<string>): Set<string> {
  const result = new Set(ids);
  const frames = items.filter((i): i is BoxItem => i.kind === "frame" && ids.has(i.id));
  for (const item of items) {
    if (isBoxItem(item) && !isLocked(item) && frames.some((f) => f.id !== item.id && containsBox(f, item))) result.add(item.id);
  }
  return result;
}

/** Selected items plus connectors whose both ends are selected. */
export function extractSubset(items: Item[], ids: ReadonlySet<string>): Item[] {
  return items.filter(
    (item) => ids.has(item.id) || (item.kind === "connector" && ids.has(item.from) && ids.has(item.to)),
  );
}

/** Clones items with fresh ids, offset, unlocked, groups and connectors remapped; connectors with missing ends are dropped. */
export function cloneItems(source: Item[], dx: number, dy: number): Item[] {
  const idMap = new Map(source.map((item) => [item.id, newId()]));
  const groupMap = new Map<string, string>();
  const groupFor = (group: string): string => groupMap.get(group) ?? groupMap.set(group, newId()).get(group)!;
  return source.flatMap((item): Item[] => {
    const { locked: _locked, ...rest } = item;
    const id = idMap.get(item.id)!;
    if (rest.kind !== "connector") {
      const { group, ...box } = rest;
      return [{ ...box, id, x: box.x + dx, y: box.y + dy, ...(group === undefined ? {} : { group: groupFor(group) }) }];
    }
    const from = idMap.get(rest.from);
    const to = idMap.get(rest.to);
    return from && to ? [{ ...rest, id, from, to }] : [];
  });
}

export function bringToFront(items: Item[], ids: ReadonlySet<string>): Item[] {
  return [...items.filter((i) => !ids.has(i.id)), ...items.filter((i) => ids.has(i.id))];
}

export function sendToBack(items: Item[], ids: ReadonlySet<string>): Item[] {
  return [...items.filter((i) => ids.has(i.id)), ...items.filter((i) => !ids.has(i.id))];
}
