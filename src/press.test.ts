import { describe, expect, it } from "vitest";
import { pressGesture, pressItem, type PressInput } from "./press";

const press = (options: Partial<PressInput> = {}): PressInput => ({
  tool: "select",
  button: 0,
  pointerType: "mouse",
  shift: false,
  spaceDown: false,
  onResizeHandle: false,
  onRotateHandle: false,
  target: "none",
  pencilSeen: false,
  ...options,
});

describe("pressGesture", () => {
  it("pans with the middle button or Space in any tool, and ignores other buttons", () => {
    expect(pressGesture(press({ button: 1, tool: "pen" }))).toBe("pan");
    expect(pressGesture(press({ spaceDown: true, target: "box" }))).toBe("pan");
    expect(pressGesture(press({ button: 2 }))).toBeUndefined();
  });

  it("draws a marquee with a mouse or pen on empty canvas or a locked item", () => {
    expect(pressGesture(press())).toBe("marquee");
    expect(pressGesture(press({ pointerType: "pen", target: "locked" }))).toBe("marquee");
  });

  it("pans with a finger on empty canvas or a locked item, a marquee only after a long press or with Shift", () => {
    expect(pressGesture(press({ pointerType: "touch" }))).toBe("touch-pan-or-marquee");
    expect(pressGesture(press({ pointerType: "touch", target: "locked" }))).toBe("touch-pan-or-marquee");
    expect(pressGesture(press({ pointerType: "touch", shift: true }))).toBe("marquee");
  });

  it("selects items and resizes from handles, with any pointer", () => {
    expect(pressGesture(press({ target: "box" }))).toBe("item");
    expect(pressGesture(press({ pointerType: "touch", target: "connector" }))).toBe("item");
    expect(pressGesture(press({ onResizeHandle: true, pointerType: "touch" }))).toBe("resize");
  });

  it("turns from the round handle, with any pointer, in the select tool only", () => {
    expect(pressGesture(press({ onRotateHandle: true, pointerType: "touch" }))).toBe("rotate");
    expect(pressGesture(press({ onRotateHandle: true, tool: "pen" }))).toBe("ink");
  });

  it("draws ink in the pen tool; fingers pan there once a pen has been seen", () => {
    expect(pressGesture(press({ tool: "pen", pointerType: "touch" }))).toBe("ink");
    expect(pressGesture(press({ tool: "pen", pointerType: "touch", pencilSeen: true }))).toBe("touch-pan");
    expect(pressGesture(press({ tool: "pen", pointerType: "pen", pencilSeen: true }))).toBe("ink");
  });

  it("connects only from box items", () => {
    expect(pressGesture(press({ tool: "connector", target: "box" }))).toBe("connect");
    expect(pressGesture(press({ tool: "connector", target: "connector" }))).toBeUndefined();
    expect(pressGesture(press({ tool: "connector" }))).toBeUndefined();
  });

  it("creates items with the creation tools wherever the press lands", () => {
    expect(pressGesture(press({ tool: "sticky", target: "box" }))).toBe("create");
    expect(pressGesture(press({ tool: "frame", pointerType: "touch" }))).toBe("create");
  });
});

describe("pressItem", () => {
  const selected = (...ids: string[]): ReadonlySet<string> => new Set(ids);

  it("selects an unselected item and moves it", () => {
    const result = pressItem({ selection: selected("a"), pressed: ["b"], additive: false, selectSeveral: false });
    expect([...result.selection]).toEqual(["b"]);
    expect(result.move).toBe(true);
    expect(result.collapseTo).toBeUndefined();
  });

  it("keeps a selection when one of its items is pressed, collapsing to that item on a tap", () => {
    const selection = selected("a", "b");
    const result = pressItem({ selection, pressed: ["b"], additive: false, selectSeveral: false });
    expect(result.selection).toBe(selection);
    expect(result.move).toBe(true);
    expect(result.collapseTo).toEqual(["b"]);
  });

  it("adds with Shift and moves, or removes with Shift and does not move", () => {
    const added = pressItem({ selection: selected("a"), pressed: ["b", "c"], additive: true, selectSeveral: false });
    expect([...added.selection]).toEqual(["a", "b", "c"]);
    expect(added.move).toBe(true);
    const removed = pressItem({ selection: selected("a", "b"), pressed: ["b"], additive: true, selectSeveral: false });
    expect([...removed.selection]).toEqual(["a"]);
    expect(removed.move).toBe(false);
  });

  it("with Select several, removes a selected item only on a tap, so a drag moves the selection", () => {
    const selection = selected("a", "b");
    const result = pressItem({ selection, pressed: ["b"], additive: true, selectSeveral: true });
    expect(result.selection).toBe(selection);
    expect(result.move).toBe(true);
    expect(result.deselectOnTap).toEqual(["b"]);
    expect(result.collapseTo).toBeUndefined();
  });

  it("with Select several, adds an unselected item", () => {
    const result = pressItem({ selection: selected("a"), pressed: ["b"], additive: true, selectSeveral: true });
    expect([...result.selection]).toEqual(["a", "b"]);
    expect(result.deselectOnTap).toBeUndefined();
  });
});
