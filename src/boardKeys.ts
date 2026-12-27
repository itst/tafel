import type { Controller } from "./controller";
import { $ } from "./dom";
import { closesOnEscape } from "./escape";
import { t } from "./i18n";
import type { Renderer } from "./render";

/**
 * Lets people use the board without a mouse: Tab reaches it, a screen reader hears what gets selected there, and B
 * goes to the bar of the selection, from which Escape leads back with the selection kept.
 */
export function setupBoardKeys(controller: Controller, renderer: Renderer): void {
  const { svg } = renderer;
  const contextBar = $<HTMLElement>(".contextbar");
  const spoken = $<HTMLElement>("#spoken");
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("role", "application");
  svg.setAttribute("aria-label", t("Board"));
  svg.setAttribute("aria-description", t("Press Enter to select something, then Tab for the next. Escape ends the selection, so that Tab leaves the board."));
  controller.onSpoken((text) => {
    spoken.textContent = text;
  });
  const layer = closesOnEscape(() => svg.focus({ preventScroll: true }), contextBar);
  controller.onBarWanted(() => {
    const button = [...contextBar.querySelectorAll("button")].find((candidate) => candidate.offsetParent !== null && !candidate.disabled);
    if (!button) return;
    layer.set(true);
    button.focus();
  });
  contextBar.addEventListener("focusout", (e) => {
    if (!(e.relatedTarget instanceof Node && contextBar.contains(e.relatedTarget))) layer.set(false);
  });
}
