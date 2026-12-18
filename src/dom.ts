import { frameOutline } from "./frameIndex";
import type { Item } from "./model";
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

/** The choices of a frame picker: the whole board (an empty value), then the board's frames as the Frames panel lists them. */
export const frameOptions = (items: Item[]): HTMLOptionElement[] =>
  [{ id: "", title: t("Whole board") }, ...frameOutline(items)].map(({ id, title }) => {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = title;
    return option;
  });
