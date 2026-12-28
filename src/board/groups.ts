import { boundsOf, isBoxItem, isLocked, newId, type Box, type BoxItem, type Item } from "./model";

/** The ids among `ids` whose items are not locked. */
export function unlockedIds(items: Item[], ids: Iterable<string>): Set<string> {
  const wanted = new Set(ids);
  return new Set(items.filter((item) => wanted.has(item.id) && !isLocked(item)).map((item) => item.id));
}

function membersByGroup(items: Item[]): Map<string, BoxItem[]> {
  const groups = new Map<string, BoxItem[]>();
  for (const item of items) {
    if (!isBoxItem(item) || item.group === undefined) continue;
    const members = groups.get(item.group);
    if (members) members.push(item);
    else groups.set(item.group, [item]);
  }
  return groups;
}

/** `ids` plus every member of each group (of two or more members) that one of them belongs to. */
export function expandGroups(items: Item[], ids: Iterable<string>): Set<string> {
  const result = new Set(ids);
  const groups = membersByGroup(items);
  const expanded = new Set<string>();
  for (const item of items) {
    if (!result.has(item.id) || !isBoxItem(item) || item.group === undefined || expanded.has(item.group)) continue;
    expanded.add(item.group);
    const members = groups.get(item.group) ?? [];
    if (members.length > 1) for (const member of members) result.add(member.id);
  }
  return result;
}

/** Puts the unlocked box items among `ids` into one new group; needs at least two. */
export function groupItems(items: Item[], ids: ReadonlySet<string>): Item[] {
  const members = new Set(
    items.filter((item) => ids.has(item.id) && isBoxItem(item) && !isLocked(item)).map((item) => item.id),
  );
  if (members.size < 2) return items;
  const group = newId();
  return items.map((item) => (members.has(item.id) && isBoxItem(item) ? { ...item, group } : item));
}

/** Removes the group from every member of each group that one of `ids` belongs to. */
export function ungroupItems(items: Item[], ids: ReadonlySet<string>): Item[] {
  const touched = new Set(
    items.flatMap((item) => (ids.has(item.id) && isBoxItem(item) && item.group !== undefined ? [item.group] : [])),
  );
  if (touched.size === 0) return items;
  return items.map((item) => {
    if (!isBoxItem(item) || item.group === undefined || !touched.has(item.group)) return item;
    const { group: _group, ...rest } = item;
    return rest;
  });
}

export function setLocked(items: Item[], ids: ReadonlySet<string>, locked: boolean): Item[] {
  return items.map((item) => {
    if (!ids.has(item.id) || isLocked(item) === locked) return item;
    if (locked) return { ...item, locked: true };
    const { locked: _locked, ...rest } = item;
    return rest;
  });
}

/** Bounds of each group of two or more members that are all in `ids`. */
export function groupBounds(items: Item[], ids: ReadonlySet<string>): Box[] {
  return [...membersByGroup(items).values()].flatMap((members) =>
    members.length > 1 && members.every((member) => ids.has(member.id)) ? [boundsOf(members)!] : [],
  );
}

/** Which of the lock and group commands apply to the selection. */
export type LockGroupState = {
  anySelected: boolean;
  /** Every selected item is locked, so the lock button unlocks and editing buttons are hidden. */
  allLocked: boolean;
  /** Two or more unlocked box items are selected that are not already exactly one group. */
  canGroup: boolean;
  /** A whole group is selected. */
  canUngroup: boolean;
  /** The lock command would do something this person may do: lock, or unlock where `canUnlock` allows it. */
  canToggleLock: boolean;
};

/** `canUnlock` is false for a guided person while moderators keep the layout locked. */
export function lockGroupState(items: Item[], selection: ReadonlySet<string>, canUnlock = true): LockGroupState {
  const selected = items.filter((item) => selection.has(item.id));
  const groupable = selected.filter((item): item is BoxItem => isBoxItem(item) && !isLocked(item));
  const groups = new Set(groupable.map((item) => item.group));
  const alreadyOneGroup = groups.size === 1 && groupable[0].group !== undefined;
  const allLocked = selected.length > 0 && selected.every(isLocked);
  return {
    anySelected: selected.length > 0,
    allLocked,
    canToggleLock: selected.length > 0 && (canUnlock || !allLocked),
    canGroup: groupable.length >= 2 && !alreadyOneGroup,
    canUngroup: groupBounds(items, selection).length > 0,
  };
}
