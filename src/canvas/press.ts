import type { Tool } from "../board/model";

/** What is under the pointer: nothing, a locked item, a box item or a connector. */
export type PressTarget = "none" | "locked" | "box" | "connector";

export type PressInput = {
  tool: Tool;
  /** `PointerEvent.button`: 0 primary, 1 middle. */
  button: number;
  /** "mouse", "pen" or "touch". */
  pointerType: string;
  shift: boolean;
  /** Space is held (Space-drag pans). */
  spaceDown: boolean;
  /** The press is on a resize handle of the current selection. */
  onResizeHandle: boolean;
  /** The press is on the round handle that turns the selected item. */
  onRotateHandle: boolean;
  target: PressTarget;
  /** A pen has touched the canvas since the page loaded, so fingers pan in the pen tool. */
  pencilSeen: boolean;
};

export type PressGesture =
  | "pan"
  | "touch-pan"
  | "touch-pan-or-marquee"
  | "resize"
  | "rotate"
  | "marquee"
  | "item"
  | "ink"
  | "connect"
  | "create";

/**
 * The gesture a press on the canvas starts, or undefined for none. Middle button or Space pans. In the select tool a
 * finger on empty canvas or a locked item pans, turning into a marquee after a long press, where a mouse or pen draws
 * a marquee at once; in the pen tool a finger pans once a pen has been seen.
 */
export function pressGesture(press: PressInput): PressGesture | undefined {
  const { tool, button, pointerType, shift, target } = press;
  if (button === 1 || (button === 0 && press.spaceDown)) return "pan";
  if (button !== 0) return undefined;
  switch (tool) {
    case "select":
      if (press.onResizeHandle) return "resize";
      if (press.onRotateHandle) return "rotate";
      if (target === "none" || target === "locked") {
        return pointerType === "touch" && !shift ? "touch-pan-or-marquee" : "marquee";
      }
      return "item";
    case "pen":
      return pointerType === "touch" && press.pencilSeen ? "touch-pan" : "ink";
    case "connector":
      return target === "box" ? "connect" : undefined;
    default:
      return "create";
  }
}

export type ItemPress = {
  selection: ReadonlySet<string>;
  /** The pressed item, or its whole group. */
  pressed: string[];
  /** Shift is held or "Select several" is on. */
  additive: boolean;
  selectSeveral: boolean;
};

export type ItemPressResult = {
  /** The new selection; the same object when it does not change. */
  selection: ReadonlySet<string>;
  /** Whether dragging now moves the selection. */
  move: boolean;
  /** Selection to collapse to if the press ends as a tap (pressing one of several selected items). */
  collapseTo?: string[];
  /** Items to deselect if the press ends as a tap ("Select several": a drag moves them instead). */
  deselectOnTap?: string[];
};

/** How pressing an unlocked item changes the selection and whether a drag then moves it. */
export function pressItem({ selection, pressed, additive, selectSeveral }: ItemPress): ItemPressResult {
  const wasSelected = pressed.every((id) => selection.has(id));
  const deselectOnTap = wasSelected && selectSeveral ? pressed : undefined;
  if (additive && !deselectOnTap) {
    const next = new Set(selection);
    for (const id of pressed) {
      if (wasSelected) next.delete(id);
      else next.add(id);
    }
    return { selection: next, move: !wasSelected };
  }
  return {
    selection: wasSelected ? selection : new Set(pressed),
    move: true,
    collapseTo: wasSelected && !additive ? pressed : undefined,
    deselectOnTap,
  };
}
