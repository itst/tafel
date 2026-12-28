type Layer = { close: () => void; element?: HTMLElement };

/** Says whether something Escape closes is open. */
export type EscapeLayer = { set(open: boolean): void };

const open: Layer[] = [];
let listening = false;

/**
 * Escape closes what was opened last, one thing per press, before it reaches the board, whose own listener is on
 * `window`. Fields and menus that handle Escape themselves stop the event before it gets here.
 */
function onKeyDown(e: KeyboardEvent): void {
  if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
  const layer = open.filter(({ element }) => !element?.closest("[hidden]")).at(-1);
  if (!layer) return;
  e.preventDefault();
  e.stopPropagation();
  open.splice(open.indexOf(layer), 1);
  layer.close();
}

/** Lets Escape call `close` while `set(true)` holds, unless `element` is hidden, also by something around it. */
export function closesOnEscape(close: () => void, element?: HTMLElement): EscapeLayer {
  const layer: Layer = { close, element };
  if (!listening) document.addEventListener("keydown", onKeyDown);
  listening = true;
  return {
    set(isOpen) {
      const at = open.indexOf(layer);
      if (isOpen && at < 0) open.push(layer);
      else if (!isOpen && at >= 0) open.splice(at, 1);
    },
  };
}
