import { $ } from "./dom";
import { read, write } from "./storage";
import type { Controller } from "./controller";
import { isTypingTarget } from "./keys";
import { frameItems, frameOutline, moveFrame, sameFrames, type FrameEntry } from "./frameIndex";
import { frameHandle, setupFrameOrder } from "./frameOrder";
import { frameBox, type FrameItem } from "./model";
import { startFrame } from "./session";
import type { SidePanels } from "./sidePanels";
import type { Workspace } from "./workspace";
import { t } from "./i18n";

const OPEN_KEY = "tafel:frames-panel";
const PANEL_MARGIN = 12;

const entryKey = (entries: FrameEntry[]): string =>
  JSON.stringify(entries.map(({ id, title, color, depth }) => [id, title, color, depth]));

/** Whether the panel was left open. */
const readOpen = (): boolean => read(OPEN_KEY) === "open";
const writeOpen = (open: boolean): void => write(OPEN_KEY, open ? "open" : undefined);

/**
 * The Frames panel: the open board's frames as a table of contents, with jump-to and "you are here". While moderating
 * a shared board, jumping to a frame brings everyone else there too, and each frame can be made the one the board
 * opens on for people who join. In a small window it covers most of the board, so `sidePanels` opens it there, and
 * going to a frame closes it.
 */
export function setupFramesPanel(workspace: Workspace, controller: Controller, sidePanels: SidePanels): void {
  const { store } = workspace;
  const panel = $<HTMLElement>("#frames-panel");
  const list = $<HTMLOListElement>("#frames-list");
  const empty = $<HTMLElement>(".frames-empty");
  const toggle = $<HTMLButtonElement>("#frames-toggle");
  const showAll = $<HTMLButtonElement>("#frames-show-all");
  let frames: FrameItem[] = [];
  let entries: FrameEntry[] = [];
  let shownKey: string | undefined;
  let shownSession: string | undefined;
  let currentId: string | undefined;
  let pending = false;

  const isOpen = (): boolean => !panel.hidden;
  const inset = (): number => (isOpen() && !sidePanels.small ? panel.offsetWidth + PANEL_MARGIN : 0);
  const userIsInList = (): boolean => panel.matches(":hover") || panel.contains(document.activeElement);

  const moderating = (): boolean => workspace.shared && workspace.facilitation.moderation.moderating;
  /** Frames are put in order for everyone, so on a shared board only by moderators. */
  const sortable = (): boolean => !workspace.facilitation.guided;
  const startId = (): string | undefined => startFrame(frames, workspace.facilitation.settings.settings.start)?.id;
  const hiddenIds = (): string[] => [...store.hiddenFrames].sort();
  const sessionKey = (): string => JSON.stringify([moderating(), sortable(), startId(), hiddenIds()]);

  const hideButton = (entry: FrameEntry): HTMLButtonElement => {
    const button = document.createElement("button");
    const isHidden = store.hiddenFrames.has(entry.id);
    button.type = "button";
    button.className = "frame-action";
    button.dataset.hide = entry.id;
    button.textContent = isHidden ? t("Show") : t("Hide");
    button.title = isHidden ? t("Show this frame and what is in it to participants") : t("Hide what is in this frame from participants until you show it");
    button.setAttribute("aria-pressed", String(isHidden));
    return button;
  };

  const startButton = (entry: FrameEntry): HTMLButtonElement => {
    const button = document.createElement("button");
    const isStart = entry.id === startId();
    button.type = "button";
    button.className = "frame-action";
    button.dataset.start = entry.id;
    button.textContent = t("Start");
    button.title = isStart ? t("People who join open the board here. Click to clear.") : t("Open the board here for people who join");
    button.setAttribute("aria-pressed", String(isStart));
    return button;
  };

  const entryButton = (entry: FrameEntry): HTMLLIElement => {
    const li = document.createElement("li");
    li.style.setProperty("--depth", String(entry.depth));
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.id = entry.id;
    button.title = moderating() ? t("Bring everyone to “{title}”", { title: entry.title }) : entry.title;
    const swatch = document.createElement("span");
    swatch.className = "frame-swatch";
    swatch.style.background = entry.color;
    const title = document.createElement("span");
    title.className = "frame-title";
    title.textContent = entry.title;
    button.append(swatch, title);
    li.dataset.frame = entry.id;
    if (sortable()) li.append(frameHandle());
    li.append(button);
    if (store.hiddenFrames.has(entry.id)) {
      li.classList.add("frame-hidden");
      title.textContent = t("{title} (hidden)", { title: entry.title });
    }
    if (moderating()) li.append(hideButton(entry), startButton(entry));
    return li;
  };

  const renderList = (): void => {
    const next = frameItems(store.items);
    const unchanged = shownKey !== undefined && sameFrames(next, frames);
    frames = next;
    const session = sessionKey();
    if (unchanged && session === shownSession) return;
    entries = frameOutline(frames);
    const key = entryKey(entries);
    if (key === shownKey && session === shownSession) return;
    shownKey = key;
    shownSession = session;
    currentId = undefined;
    const focusedId = list.contains(document.activeElement)
      ? (document.activeElement as HTMLElement).dataset.id
      : undefined;
    list.classList.toggle("sortable", sortable());
    list.replaceChildren(...entries.map(entryButton));
    if (focusedId) list.querySelector<HTMLButtonElement>(`button[data-id="${CSS.escape(focusedId)}"]`)?.focus();
    empty.hidden = entries.length > 0;
    showAll.hidden = !moderating() || store.hiddenFrames.size === 0;
  };

  const renderCurrent = (): void => {
    const id = controller.viewport.frameInView(inset());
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
    if (!isOpen() || order.dragging) return;
    renderList();
    renderCurrent();
  };

  const scheduleUpdate = (): void => {
    if (pending || !isOpen()) return;
    pending = true;
    requestAnimationFrame(update);
  };

  const show = (open: boolean): void => {
    panel.hidden = !open;
    toggle.classList.toggle("active", open);
    toggle.setAttribute("aria-pressed", String(open));
    shownKey = undefined;
    currentId = undefined;
    update();
  };

  const toggleOpen = (): void => {
    if (sidePanels.small) return sidePanels.toggle("frames");
    writeOpen(!isOpen());
    show(!isOpen());
  };

  const showWhatApplies = (): void => {
    const open = sidePanels.small ? sidePanels.shown === "frames" : readOpen();
    if (open !== isOpen()) show(open);
  };

  const order = setupFrameOrder(list, {
    entries: () => entries,
    allowed: sortable,
    move: (id, before) => store.commit(moveFrame(store.items, id, before)),
    done: update,
  });

  list.addEventListener("click", (e) => {
    const start = (e.target as Element).closest<HTMLButtonElement>("button[data-start]")?.dataset.start;
    if (start) return workspace.facilitation.settings.setStart(start === startId() ? undefined : start);
    const hide = (e.target as Element).closest<HTMLButtonElement>("button[data-hide]")?.dataset.hide;
    if (hide) return workspace.facilitation.settings.setHidden(hide, !store.hiddenFrames.has(hide));
    const id = (e.target as Element).closest<HTMLButtonElement>("button[data-id]")?.dataset.id;
    const item = id ? store.find(id) : undefined;
    if (item?.kind !== "frame") return;
    controller.viewport.goToFrame(item, inset());
    if (moderating()) workspace.facilitation.gather(frameBox(item), true);
    sidePanels.close();
  });
  showAll.addEventListener("click", () => workspace.facilitation.settings.showAll());
  toggle.addEventListener("click", toggleOpen);
  window.addEventListener("keydown", (e) => {
    if (isTypingTarget(e.target) || document.querySelector("dialog[open]")) return;
    if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "f") return;
    e.preventDefault();
    if (!e.repeat) toggleOpen();
  });
  window.addEventListener("resize", () => {
    currentId = undefined;
    scheduleUpdate();
  });
  store.subscribe(scheduleUpdate);
  workspace.onModerationChange(scheduleUpdate);
  workspace.onSettingsChange(scheduleUpdate);
  sidePanels.onChange(showWhatApplies);
  showWhatApplies();
}
