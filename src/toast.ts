export const TOAST_DURATION_MS = 5000;

export type ShowToast = (message: string) => void;

/**
 * Shows messages in `element` for a few seconds each. Messages that arrive together, such as why several dropped
 * files were left out, share one toast, a line each; a later message replaces them.
 */
export function createToast(element: HTMLElement): ShowToast {
  let together: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (message) => {
    if (together.length === 0) setTimeout(() => (together = []));
    together.push(message);
    element.textContent = together.join("\n");
    element.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => (element.hidden = true), together.length * TOAST_DURATION_MS);
  };
}
