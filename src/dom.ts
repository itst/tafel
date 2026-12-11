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
