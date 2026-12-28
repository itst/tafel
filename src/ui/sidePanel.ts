import { $ } from "../dom";
import { closesOnEscape } from "./escape";
import { Listeners } from "../listeners";
import type { Controller } from "../canvas/controller";
import type { Store } from "../board/store";

/** Windows with the short bar and the Frames button on the right: phones, upright and sideways. The styles use the same condition. */
export const SMALL_WINDOW = "(max-width: 640px), (max-height: 500px)";

/**
 * Whether a small window shows the Frames panel, opened by its button on the right edge. Larger windows have room
 * for it beside the board, so there the panel decides itself and `open` stays false.
 */
export class SidePanel {
  private isOpen = false;
  private readonly changed = new Listeners();

  constructor(private isSmall: boolean) {}

  get small(): boolean {
    return this.isSmall;
  }

  get open(): boolean {
    return this.isOpen;
  }

  toggle(): void {
    this.setOpen(!this.isOpen);
  }

  close(): void {
    this.setOpen(false);
  }

  /** The window became small or large; a small one starts without the panel, which would cover most of the board. */
  resize(small: boolean): void {
    if (small === this.isSmall) return;
    this.isSmall = small;
    this.isOpen = false;
    this.changed.emit();
  }

  onChange(listener: () => void): void {
    this.changed.add(listener);
  }

  private setOpen(open: boolean): void {
    if (!this.isSmall || open === this.isOpen) return;
    this.isOpen = open;
    this.changed.emit();
  }
}

/**
 * The button on the right edge of small windows. The panel and the bar of a selection need the same space there, so
 * opening one ends the other.
 */
export function setupSidePanel(store: Store, controller: Controller): SidePanel {
  const query = matchMedia(SMALL_WINDOW);
  const panel = new SidePanel(query.matches);
  query.addEventListener("change", () => panel.resize(query.matches));
  const button = $<HTMLButtonElement>('.panel-rail [data-panel="frames"]');
  /** Closes the panel and gives the focus back to its button. */
  const leave = (): void => {
    panel.close();
    button.focus();
  };
  button.addEventListener("click", () => panel.toggle());
  $<HTMLButtonElement>("#frames-panel [data-close-panel]").addEventListener("click", leave);
  const layer = closesOnEscape(leave);
  panel.onChange(() => {
    layer.set(panel.open);
    button.setAttribute("aria-expanded", String(panel.open));
    if (!panel.open) return;
    controller.finishEditing();
    store.select([]);
  });
  store.subscribe(() => {
    if (store.selection.size > 0) panel.close();
  });
  return panel;
}
