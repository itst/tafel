import { frameOutline } from "./board/frameIndex";
import type { Item } from "./board/model";
import { t } from "./i18n";

/** The element matching `selector`; throws when the page lacks it, since the HTML chrome is static. */
export const $ = <T extends Element>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
};

/** Sets text only when it differs, so unchanged updates leave the DOM alone. */
export const setText = (el: Element, text: string): void => {
  if (el.textContent !== text) el.textContent = text;
};

export const setHidden = (el: HTMLElement, hidden: boolean): void => {
  if (el.hidden !== hidden) el.hidden = hidden;
};

export function option(value: string, text: string): HTMLOptionElement {
  const el = document.createElement("option");
  el.value = value;
  el.textContent = text;
  return el;
}

/** The choices of a frame picker: the whole board (an empty value), then the board's frames as the Frames panel lists them. */
export const frameOptions = (items: Item[]): HTMLOptionElement[] => [option("", t("Whole board")), ...frameOutline(items).map(({ id, title }) => option(id, title))];

/** Marks a button that stays on, such as the active tool: by color, and as pressed for screen readers. */
export function markActive(button: HTMLElement, active: boolean): void {
  button.classList.toggle("active", active);
  button.setAttribute("aria-pressed", String(active));
}
