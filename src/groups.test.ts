import { describe, expect, it } from "vitest";
import { expandGroups, groupBounds, groupItems, lockGroupState, setLocked, ungroupItems, unlockedIds } from "./groups";
import { createBoxItem, isLocked, type BoxItem, type ConnectorItem, type Item } from "./model";
import { cloneItems } from "./ops";
import { isValidItem } from "./sanitize";

const sticky = (id: string, x = 0, y = 0): BoxItem => ({ ...createBoxItem("sticky", { x, y, w: 100, h: 100 }), id });
const connector = (id: string): ConnectorItem => ({ id, kind: "connector", from: "a", to: "b", color: "#000000" });
const groupOf = (items: Item[], id: string): string | undefined => (items.find((item) => item.id === id) as BoxItem).group;

describe("validation", () => {
  it("rejects locked values other than true and non-string groups", () => {
    expect(isValidItem({ ...sticky("a"), locked: false })).toBe(false);
    expect(isValidItem({ ...sticky("a"), locked: true })).toBe(true);
    expect(isValidItem({ ...sticky("a"), group: 5 })).toBe(false);
    expect(isValidItem({ ...sticky("a"), group: "g" })).toBe(true);
    expect(isValidItem({ ...connector("c"), group: "g" })).toBe(false);
    expect(isValidItem({ ...connector("c"), locked: true })).toBe(true);
  });
});

describe("groups", () => {
  it("expands a member to its whole group", () => {
    const items = [{ ...sticky("a"), group: "g" }, { ...sticky("b"), group: "g" }, sticky("c")];
    expect(expandGroups(items, ["a"])).toEqual(new Set(["a", "b"]));
  });
  it("treats a one-member group as ungrouped", () => {
    expect(expandGroups([{ ...sticky("a"), group: "g" }], ["a"])).toEqual(new Set(["a"]));
  });
  it("groups only unlocked box items and needs two", () => {
    const items = [sticky("a"), { ...sticky("b"), locked: true as const }, connector("c")];
    expect(groupItems(items, new Set(["a", "b", "c"]))).toBe(items);
  });
  it("gives grouped items one fresh shared id", () => {
    const out = groupItems([sticky("a"), sticky("b")], new Set(["a", "b"]));
    expect(groupOf(out, "a")).toBeTypeOf("string");
    expect(groupOf(out, "a")).toBe(groupOf(out, "b"));
  });
  it("ungroups by removing the field from every member of a touched group", () => {
    const out = ungroupItems([{ ...sticky("a"), group: "g" }, { ...sticky("b"), group: "g" }], new Set(["a"]));
    expect(out.every((item) => !("group" in item))).toBe(true);
  });
  it("returns bounds only for groups whose members are all selected", () => {
    const items = [{ ...sticky("a", 0, 0), group: "g" }, { ...sticky("b", 200, 0), group: "g" }];
    expect(groupBounds(items, new Set(["a", "b"]))).toEqual([{ x: 0, y: 0, w: 300, h: 100 }]);
    expect(groupBounds(items, new Set(["a"]))).toEqual([]);
  });
});

describe("lock", () => {
  it("filters locked ids", () => {
    expect(unlockedIds([sticky("a"), { ...sticky("b"), locked: true as const }], ["a", "b"])).toEqual(new Set(["a"]));
  });
  it("locks and unlocks by adding and removing the field", () => {
    const locked = setLocked([sticky("a")], new Set(["a"]), true);
    expect(isLocked(locked[0])).toBe(true);
    expect("locked" in setLocked(locked, new Set(["a"]), false)[0]).toBe(false);
  });
});

describe("cloneItems", () => {
  it("drops locked and remaps groups to one fresh id", () => {
    const source = [
      { ...sticky("a"), group: "g", locked: true as const },
      { ...sticky("b"), group: "g", locked: true as const },
    ];
    const copies = cloneItems(source, 10, 10);
    expect(copies.some(isLocked)).toBe(false);
    const groups = copies.map((item) => (item as BoxItem).group);
    expect(groups[0]).toBe(groups[1]);
    expect(groups[0]).not.toBe("g");
  });
});

describe("expandGroups performance", () => {
  it("expands a 5000-member group in under 50 ms", () => {
    const items = Array.from({ length: 5000 }, (_, i) => ({ ...sticky(`n${i}`, i * 10, 0), group: "g" }));
    const started = performance.now();
    expect(expandGroups(items, ["n0"]).size).toBe(5000);
    expect(performance.now() - started).toBeLessThan(50);
  });
});

describe("lockGroupState", () => {
  const state = (items: Item[], selected: string[]) => lockGroupState(items, new Set(selected));

  it("offers nothing without a selection", () => {
    expect(state([sticky("a")], [])).toEqual({ anySelected: false, allLocked: false, canGroup: false, canUngroup: false, canToggleLock: false });
  });

  it("offers grouping for two unlocked box items, ignoring locked ones and connectors", () => {
    const items = [sticky("a"), sticky("b"), { ...sticky("c"), locked: true as const }, connector("d")];
    expect(state(items, ["a", "b"]).canGroup).toBe(true);
    expect(state(items, ["a", "c", "d"]).canGroup).toBe(false);
  });

  it("offers ungrouping, not grouping, when the selection is exactly one group", () => {
    const items = [{ ...sticky("a"), group: "g" }, { ...sticky("b"), group: "g" }, sticky("c")];
    expect(state(items, ["a", "b"])).toMatchObject({ canGroup: false, canUngroup: true });
    expect(state(items, ["a", "b", "c"])).toMatchObject({ canGroup: true, canUngroup: true });
  });

  it("reports when everything selected is locked", () => {
    const items = [{ ...sticky("a"), locked: true as const }, sticky("b")];
    expect(state(items, ["a"]).allLocked).toBe(true);
    expect(state(items, ["a", "b"]).allLocked).toBe(false);
  });
});

describe("lockGroupState with a locked layout", () => {
  const sticky = createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }, "a");
  const lockedSticky: Item = { ...createBoxItem("sticky", { x: 200, y: 0, w: 100, h: 100 }, "b"), locked: true };

  it("offers no unlock for locked items while the layout is locked for this person", () => {
    expect(lockGroupState([lockedSticky], new Set([lockedSticky.id]), false).canToggleLock).toBe(false);
    expect(lockGroupState([lockedSticky], new Set([lockedSticky.id]), true).canToggleLock).toBe(true);
    expect(lockGroupState([sticky], new Set([sticky.id]), false).canToggleLock).toBe(true);
  });

  it("offers no lock toggle for a mixed selection that could only be locked further", () => {
    expect(lockGroupState([sticky, lockedSticky], new Set([sticky.id, lockedSticky.id]), false).canToggleLock).toBe(true);
    expect(lockGroupState([sticky], new Set(), false).canToggleLock).toBe(false);
  });
});
