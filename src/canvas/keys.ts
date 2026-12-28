import type { ArrangeAction } from "../board/arrange";
import type { Format, Tool } from "../board/model";

/** Whether `target` takes typed text, so key presses there are typing, not shortcuts. */
export const isTypingTarget = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

/** The parts of a key press that decide what it does. */
export type KeyPress = {
  key: string;
  code: string;
  shift: boolean;
  /** Ctrl or ⌘. */
  mod: boolean;
  alt: boolean;
  /** How many items are selected. */
  selected: number;
  /** What has the focus: the board, nothing in particular, or a button or panel. */
  focus: "board" | "page" | "control";
};

export type KeyCommand =
  | {
      type:
        | "undo"
        | "redo"
        | "selectAll"
        | "toggleLock"
        | "group"
        | "ungroup"
        | "duplicate"
        | "resetZoom"
        | "fit"
        | "delete"
        | "cancel"
        | "edit"
        | "front"
        | "back"
        | "enter"
        | "bar";
    }
  | { type: "step"; back: boolean }
  | { type: "zoom"; factor: number }
  | { type: "fontSize"; step: 1 | -1 }
  | { type: "format"; format: Format }
  | { type: "nudge"; dx: number; dy: number }
  | { type: "arrange"; action: ArrangeAction }
  | { type: "tool"; tool: Tool };

export const ZOOM_STEP = 1.2;
const NUDGE = 1;
const SHIFT_NUDGE = 10;

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  n: "sticky",
  t: "text",
  r: "rect",
  o: "ellipse",
  f: "frame",
  p: "pen",
  c: "connector",
};

const ARROWS: Record<string, { dx: number; dy: number }> = {
  arrowleft: { dx: -1, dy: 0 },
  arrowright: { dx: 1, dy: 0 },
  arrowup: { dx: 0, dy: -1 },
  arrowdown: { dx: 0, dy: 1 },
};

const ARRANGE_KEYS: Record<string, ArrangeAction> = {
  KeyA: { align: "left" },
  KeyD: { align: "right" },
  KeyW: { align: "top" },
  KeyS: { align: "bottom" },
  KeyH: { align: "center" },
  KeyV: { align: "middle" },
};

/** Alt + letter, matched by `code` because Option + letter types other characters on macOS; Shift + H/V distributes. */
function arrangeAction({ code, shift }: KeyPress): ArrangeAction | undefined {
  if (shift) return code === "KeyH" ? { distribute: "x" } : code === "KeyV" ? { distribute: "y" } : undefined;
  return ARRANGE_KEYS[code];
}

/**
 * The board command for a key press, or undefined if the board ignores it. Letters match `key`, so they follow the
 * user's layout; Shift + digit or punctuation and Alt shortcuts match `code`, since `key` is then another character.
 * Space (pan) is handled by the controller, since it lasts until the key is released.
 */
export function keyCommand(press: KeyPress): KeyCommand | undefined {
  const { code, shift, mod, alt, selected } = press;
  const key = press.key.toLowerCase();
  if (mod && key === "z") return { type: shift ? "redo" : "undo" };
  if (mod && key === "y") return { type: "redo" };
  if (mod && key === "a") return { type: "selectAll" };
  if (mod && key === "l" && shift) return { type: "toggleLock" };
  if (mod && key === "g") return { type: shift ? "ungroup" : "group" };
  if (mod && !alt && key === "b" && !shift) return { type: "format", format: "bold" };
  if (mod && !alt && key === "i" && !shift) return { type: "format", format: "italic" };
  if (mod && !alt && key === "x" && shift) return { type: "format", format: "strike" };
  if (mod && key === "d") return { type: "duplicate" };
  if (mod && (key === "=" || key === "+")) return { type: "zoom", factor: ZOOM_STEP };
  if (mod && key === "-") return { type: "zoom", factor: 1 / ZOOM_STEP };
  if (mod && key === "0") return { type: "resetZoom" };
  if (shift && code === "Digit1") return { type: "fit" };
  if (mod && shift && code === "Period") return { type: "fontSize", step: 1 };
  if (mod && shift && code === "Comma") return { type: "fontSize", step: -1 };
  if (key === "delete" || key === "backspace") return { type: "delete" };
  if (key === "escape") return { type: "cancel" };
  if (key === "enter" && selected === 1) return { type: "edit" };
  if (key === "enter" && selected === 0 && press.focus === "board") return { type: "enter" };
  if (key === "tab" && !mod && !alt && selected > 0 && press.focus !== "control") return { type: "step", back: shift };
  if (key === "b" && !mod && !alt && !shift && selected > 0) return { type: "bar" };
  const arrow = ARROWS[key];
  if (arrow && selected > 0) {
    const step = shift ? SHIFT_NUDGE : NUDGE;
    return { type: "nudge", dx: arrow.dx * step, dy: arrow.dy * step };
  }
  const arrange = alt && !mod ? arrangeAction(press) : undefined;
  if (arrange) return { type: "arrange", action: arrange };
  if (key === "]") return { type: "front" };
  if (key === "[") return { type: "back" };
  if (!mod && !alt && !shift && TOOL_KEYS[key]) return { type: "tool", tool: TOOL_KEYS[key] };
  return undefined;
}
