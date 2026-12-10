import type { Controller } from "./controller";
import { isTypingTarget } from "./keys";
import { currentFrame, frameItems, frameOutline, sameFrames, type FrameEntry } from "./frameIndex";
import { frameBox, type FrameItem } from "./model";
import type { Store } from "./store";

const OPEN_KEY = "tafel:frames-panel";
const PANEL_MARGIN = 12;
const JUMP_MAX_ZOOM = 1;

const $ = <T extends Element>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
};

const entryKey = (entries: FrameEntry[]): string =>
  JSON.stringify(entries.map(({ id, title, color, depth }) => [id, title, color, depth]));

/** Whether the panel was left open, `false` when storage is unavailable (e.g. blocked by the browser). */
function readOpen(): boolean {
  try {
    return localStorage.getItem(OPEN_KEY) === "open";
  } catch {
    return false;
  }
}

/** Remembers the open state; does nothing when storage is unavailable. */
function writeOpen(open: boolean): void {
  try {
    if (open) localStorage.setItem(OPEN_KEY, "open");
    else localStorage.removeItem(OPEN_KEY);
  } catch {
    return;
  }
}

/** The Frames panel: the open board's frames as a table of contents, with jump-to and "you are here". */
export function setupFramesPanel(store: Store, controller: Controller): void {
  const panel = $<HTMLElement>("#frames-panel");
  const list = $<HTMLOListElement>("#frames-list");
  const empty = $<HTMLElement>(".frames-empty");
  const toggle = $<HTMLButtonElement>("#frames-toggle");
  let frames: FrameItem[] = [];
  let shownKey: string | undefined;
  let currentId: string | undefined;
  let pending = false;

  const isOpen = (): boolean => !panel.hidden;
  const inset = (): number => (isOpen() ? panel.offsetWidth + PANEL_MARGIN : 0);
  const userIsInList = (): boolean => panel.matches(":hover") || panel.contains(document.activeElement);

  const entryButton = (entry: FrameEntry): HTMLLIElement => {
    const li = document.createElement("li");
    li.style.setProperty("--depth", String(entry.depth));
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.id = entry.id;
    button.title = entry.title;
    const swatch = document.createElement("span");
    swatch.className = "frame-swatch";
    swatch.style.background = entry.color;
    const title = document.createElement("span");
    title.className = "frame-title";
    title.textContent = entry.title;
    button.append(swatch, title);
    li.append(button);
    return li;
  };

  const renderList = (): void => {
    const next = frameItems(store.items);
    if (shownKey !== undefined && sameFrames(next, frames)) return;
    frames = next;
    const entries = frameOutline(frames);
    const key = entryKey(entries);
    if (key === shownKey) return;
    shownKey = key;
    currentId = undefined;
    const focusedId = list.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.id
      : undefined;
    list.replaceChildren(...entries.map(entryButton));
    if (focusedId) list.querySelector<HTMLButtonElement>(`button[data-id="${CSS.escape(focusedId)}"]`)?.focus();
    empty.hidden = entries.length > 0;
  };

  const renderCurrent = (): void => {
    const id = currentFrame(frames, controller.visibleWorldBox(inset()));
    if (id === currentId) return;
    currentId = id;
    const follow = !userIsInList();
    for (const button of list.querySelectorAll<HTMLButtonElement>("button")) {
      if (button.dataset.id === id) {
        button.setAttribute("aria-current", "location");
        if (follow) button.scrollIntoView({ block: "nearest" });
      } else button.removeAttribute("aria-current");
    }
  };

  const update = (): void => {
    pending = false;
    if (!isOpen()) return;
    renderList();
    renderCurrent();
  };

  const scheduleUpdate = (): void => {
    if (pending || !isOpen()) return;
    pending = true;
    requestAnimationFrame(update);
  };

  const setOpen = (open: boolean): void => {
    panel.hidden = !open;
    toggle.classList.toggle("active", open);
    toggle.setAttribute("aria-pressed", String(open));
    writeOpen(open);
    shownKey = undefined;
    currentId = undefined;
    update();
  };

  list.addEventListener("click", (e) => {
    const id = (e.target as Element).closest<HTMLButtonElement>("button[data-id]")?.dataset.id;
    const item = id ? store.find(id) : undefined;
    if (item?.kind === "frame") controller.fitBox(frameBox(item), JUMP_MAX_ZOOM, inset());
  });
  toggle.addEventListener("click", () => setOpen(!isOpen()));
  window.addEventListener("keydown", (e) => {
    if (isTypingTarget(e.target) || document.querySelector("dialog[open]")) return;
    if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "f") return;
    e.preventDefault();
    if (!e.repeat) setOpen(!isOpen());
  });
  window.addEventListener("resize", () => {
    currentId = undefined;
    scheduleUpdate();
  });
  store.subscribe(scheduleUpdate);
  setOpen(readOpen());
}
