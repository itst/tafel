import { $, setHidden } from "./dom";
import { closesOnEscape } from "./escape";
import { Listeners } from "./listeners";
import type { Controller } from "./controller";
import type { Store } from "./store";

export type SidePanel = "frames" | "voting";

/** Windows with the short bar and the panel buttons on the right: phones, upright and sideways. The styles use the same condition. */
export const SMALL_WINDOW = "(max-width: 640px), (max-height: 500px)";

/**
 * Which side panel a small window shows: at most one, opened by its button on the right edge. Larger windows have
 * room for both, so there the panels decide themselves and `shown` stays empty.
 */
export class SidePanels {
  private panel?: SidePanel;
  private readonly changed = new Listeners();

  constructor(private isSmall: boolean) {}

  get small(): boolean {
    return this.isSmall;
  }

  get shown(): SidePanel | undefined {
    return this.panel;
  }

  /** Opens `panel` in place of the other one, or closes it when it is the open one. */
  toggle(panel: SidePanel): void {
    this.show(this.panel === panel ? undefined : panel);
  }

  close(): void {
    this.show(undefined);
  }

  /** The window became small or large; a small one starts without a panel, which would cover most of the board. */
  resize(small: boolean): void {
    if (small === this.isSmall) return;
    this.isSmall = small;
    this.panel = undefined;
    this.changed.emit();
  }

  onChange(listener: () => void): void {
    this.changed.add(listener);
  }

  private show(panel: SidePanel | undefined): void {
    if (!this.isSmall || panel === this.panel) return;
    this.panel = panel;
    this.changed.emit();
  }
}

/**
 * The buttons on the right edge of small windows. A panel and the bar of a selection need the same space there, so
 * opening one ends the other.
 */
export function setupSidePanels(store: Store, controller: Controller): SidePanels {
  const query = matchMedia(SMALL_WINDOW);
  const panels = new SidePanels(query.matches);
  query.addEventListener("change", () => panels.resize(query.matches));
  const buttons = [...document.querySelectorAll<HTMLButtonElement>(".panel-rail [data-panel]")];
  for (const button of buttons) button.addEventListener("click", () => panels.toggle(button.dataset.panel as SidePanel));
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-close-panel]")) button.addEventListener("click", () => panels.close());
  const votesLeft = $<HTMLButtonElement>("#votes-left");
  votesLeft.addEventListener("click", () => panels.toggle("voting"));
  const layer = closesOnEscape(() => panels.close());
  panels.onChange(() => {
    layer.set(panels.shown !== undefined);
    for (const button of [...buttons, votesLeft]) button.setAttribute("aria-expanded", String((button.dataset.panel ?? "voting") === panels.shown));
    if (panels.shown === undefined) return;
    controller.finishEditing();
    store.select([]);
  });
  store.subscribe(() => {
    if (store.selection.size > 0) panels.close();
  });
  return panels;
}

/** Shows or hides the button of `panel`, whose panel closes when there is nothing in it any more. */
export function offerPanel(panels: SidePanels, panel: SidePanel, offered: boolean): void {
  setHidden($<HTMLElement>(`.panel-rail [data-panel="${panel}"]`), !offered);
  if (!offered && panels.shown === panel) panels.close();
}
