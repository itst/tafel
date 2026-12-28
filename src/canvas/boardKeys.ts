import type { Controller } from "./controller";
import { $ } from "../dom";
import { closesOnEscape } from "../ui/escape";
import { t } from "../i18n";
import type { Renderer } from "./render";

/**
 * Lets people use the board without a mouse: Tab reaches it, a screen reader hears what gets selected there, and B
 * goes to the bar of the selection, from which Escape leads back with the selection kept. Unless told otherwise in the
 * system settings, Safari's Tab skips buttons without a `tabindex` of their own, so those in the bar get one.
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
  for (const button of contextBar.querySelectorAll("button")) button.tabIndex = 0;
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
