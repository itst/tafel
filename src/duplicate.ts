import type { Item } from "./model";

/** Which sticky notes a duplicate keeps: all, only the locked ones, or none. */
export type KeptStickies = "all" | "locked" | "none";

/** How many sticky notes a duplicate would carry, and how many of them are locked. */
export function stickyCounts(items: Item[], concealed: ReadonlySet<string>): { all: number; locked: number } {
  let all = 0;
  let locked = 0;
  for (const item of items) {
    if (item.kind !== "sticky" || concealed.has(item.id)) continue;
    all += 1;
    if (item.locked) locked += 1;
  }
  return { all, locked };
}

/**
 * The items of a duplicate: everything but what `concealed` hides and the sticky notes `kept` leaves out, and without
 * connectors that lost an end. Ids stay as they are, since session settings refer to frames by id.
 */
export function duplicateItems(items: Item[], kept: KeptStickies, concealed: ReadonlySet<string>): Item[] {
  const keeps = (item: Item): boolean => {
    if (concealed.has(item.id)) return false;
    if (item.kind !== "sticky" || kept === "all") return true;
    return kept === "locked" && item.locked === true;
  };
  const boxes = items.filter((item) => item.kind !== "connector" && keeps(item));
  const ids = new Set(boxes.map((item) => item.id));
  return items.filter((item) => (item.kind === "connector" ? keeps(item) && ids.has(item.from) && ids.has(item.to) : ids.has(item.id)));
}
