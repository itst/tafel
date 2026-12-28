import { describe, expect, it } from "vitest";
import { keyCommand, ZOOM_STEP, type KeyPress } from "./keys";

const press = (key: string, options: Partial<KeyPress> = {}): KeyPress => ({
  key,
  code: "",
  shift: false,
  mod: false,
  alt: false,
  selected: 0,
  focus: "page",
  ...options,
});

describe("keyCommand", () => {
  it("picks tools by letter, following the keyboard layout, but not with modifiers", () => {
    expect(keyCommand(press("f"))).toEqual({ type: "tool", tool: "frame" });
    expect(keyCommand(press("N"))).toEqual({ type: "tool", tool: "sticky" });
    expect(keyCommand(press("F", { shift: true, code: "KeyF" }))).toBeUndefined();
    expect(keyCommand(press("p", { mod: true }))).toBeUndefined();
  });

  it("undoes and redoes", () => {
    expect(keyCommand(press("z", { mod: true }))).toEqual({ type: "undo" });
    expect(keyCommand(press("Z", { mod: true, shift: true }))).toEqual({ type: "redo" });
    expect(keyCommand(press("y", { mod: true }))).toEqual({ type: "redo" });
  });

  it("fits with Shift 1 whatever character the layout types", () => {
    expect(keyCommand(press("!", { shift: true, code: "Digit1" }))).toEqual({ type: "fit" });
    expect(keyCommand(press("1", { shift: false, code: "Digit1" }))).toBeUndefined();
  });

  it("steps the font size by key position", () => {
    expect(keyCommand(press(":", { mod: true, shift: true, code: "Period" }))).toEqual({ type: "fontSize", step: 1 });
    expect(keyCommand(press(";", { mod: true, shift: true, code: "Comma" }))).toEqual({ type: "fontSize", step: -1 });
  });

  it("zooms", () => {
    expect(keyCommand(press("+", { mod: true }))).toEqual({ type: "zoom", factor: ZOOM_STEP });
    expect(keyCommand(press("-", { mod: true }))).toEqual({ type: "zoom", factor: 1 / ZOOM_STEP });
    expect(keyCommand(press("0", { mod: true }))).toEqual({ type: "resetZoom" });
  });

  it("nudges only a selection, further with Shift", () => {
    expect(keyCommand(press("ArrowLeft"))).toBeUndefined();
    expect(keyCommand(press("ArrowLeft", { selected: 2 }))).toEqual({ type: "nudge", dx: -1, dy: 0 });
    expect(keyCommand(press("ArrowDown", { selected: 1, shift: true }))).toEqual({ type: "nudge", dx: 0, dy: 10 });
  });

  it("edits with Enter only when one item is selected", () => {
    expect(keyCommand(press("Enter", { selected: 1 }))).toEqual({ type: "edit" });
    expect(keyCommand(press("Enter", { selected: 2 }))).toBeUndefined();
  });

  it("walks through the items with Tab while something is selected and no control has the focus", () => {
    expect(keyCommand(press("Tab", { selected: 1, focus: "board" }))).toEqual({ type: "step", back: false });
    expect(keyCommand(press("Tab", { selected: 1, focus: "page", shift: true }))).toEqual({ type: "step", back: true });
    expect(keyCommand(press("Tab", { selected: 1, focus: "control" }))).toBeUndefined();
    expect(keyCommand(press("Tab", { selected: 0, focus: "board" }))).toBeUndefined();
    expect(keyCommand(press("Tab", { selected: 1, focus: "board", alt: true }))).toBeUndefined();
    expect(keyCommand(press("Tab", { selected: 1, focus: "board", mod: true }))).toBeUndefined();
  });

  it("starts with Enter on the board itself and goes to the bar of a selection with B", () => {
    expect(keyCommand(press("Enter", { focus: "board" }))).toEqual({ type: "enter" });
    expect(keyCommand(press("Enter", { focus: "page" }))).toBeUndefined();
    expect(keyCommand(press("b", { selected: 2 }))).toEqual({ type: "bar" });
    expect(keyCommand(press("b"))).toBeUndefined();
  });

  it("arranges with Alt by key position, since Option types other characters on macOS", () => {
    expect(keyCommand(press("å", { alt: true, code: "KeyA" }))).toEqual({ type: "arrange", action: { align: "left" } });
    expect(keyCommand(press("Ó", { alt: true, shift: true, code: "KeyH" }))).toEqual({
      type: "arrange",
      action: { distribute: "x" },
    });
    expect(keyCommand(press("a", { alt: true, mod: true, code: "KeyA" }))).toEqual({ type: "selectAll" });
  });

  it("locks, groups and duplicates", () => {
    expect(keyCommand(press("L", { mod: true, shift: true }))).toEqual({ type: "toggleLock" });
    expect(keyCommand(press("l", { mod: true }))).toBeUndefined();
    expect(keyCommand(press("g", { mod: true }))).toEqual({ type: "group" });
    expect(keyCommand(press("G", { mod: true, shift: true }))).toEqual({ type: "ungroup" });
    expect(keyCommand(press("d", { mod: true }))).toEqual({ type: "duplicate" });
  });

  it("deletes, cancels and reorders", () => {
    expect(keyCommand(press("Backspace"))).toEqual({ type: "delete" });
    expect(keyCommand(press("Delete"))).toEqual({ type: "delete" });
    expect(keyCommand(press("Escape"))).toEqual({ type: "cancel" });
    expect(keyCommand(press("]"))).toEqual({ type: "front" });
    expect(keyCommand(press("["))).toEqual({ type: "back" });
  });

  it("formats text, leaving cut and similar keys alone", () => {
    expect(keyCommand(press("b", { mod: true }))).toEqual({ type: "format", format: "bold" });
    expect(keyCommand(press("i", { mod: true }))).toEqual({ type: "format", format: "italic" });
    expect(keyCommand(press("X", { mod: true, shift: true }))).toEqual({ type: "format", format: "strike" });
    for (const other of [press("B", { mod: true, shift: true }), press("x", { mod: true }), press("b"), press("b", { mod: true, alt: true })]) {
      expect(keyCommand(other)).toBeUndefined();
    }
  });

  it("ignores other keys", () => {
    expect(keyCommand(press("x"))).toBeUndefined();
    expect(keyCommand(press("Tab"))).toBeUndefined();
  });
});
