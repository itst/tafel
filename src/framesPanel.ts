import { $ } from "./dom";
import { read, write } from "./storage";
import type { Controller } from "./controller";
import { isTypingTarget } from "./keys";
import { frameItems, frameOutline, moveFrame, sameFrames, type FrameEntry } from "./frameIndex";
import { frameHandle, setupFrameOrder } from "./frameOrder";
import { frameBox, type FrameItem } from "./model";
import { svgElement } from "./render";
import { startFrame } from "./session";
import type { SidePanel } from "./sidePanel";
import type { Workspace } from "./workspace";
import { t } from "./i18n";

const OPEN_KEY = "tafel:frames-panel";
const TOLD_KEY = "tafel:frames-moved-alone";

const EYE = "M2.5 10S5.2 5 10 5s7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5zM12.2 10a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0z";
const CLOSED_EYE = "M3 3l14 14M8.2 5.2A7.6 7.6 0 0 1 17.5 10a11 11 0 0 1-2 2.6M5.2 7A11 11 0 0 0 2.5 10a7.8 7.8 0 0 0 10 4.3";
const ARRIVAL = "M3 10h9M9 6.5l3.5 3.5L9 13.5M16 4v12";

const entryKey = (entries: FrameEntry[]): string =>
  JSON.stringify(entries.map(({ id, title, color, depth }) => [id, title, color, depth]));

/** Whether the panel was left open. */
const readOpen = (): boolean => read(OPEN_KEY) === "open";
const writeOpen = (open: boolean): void => write(OPEN_KEY, open ? "open" : undefined);

/**
 * The Frames panel: the open board's frames as a table of contents, with jump-to and "you are here". Going to a frame
 * moves only this person. While moderating a shared board, one button below the list brings everyone else along, an eye
 * beside each frame hides it, and the frame people arrive at is marked; the styles offer that mark on the current frame
 * too, to move it there. In a small window the panel covers most of the board, so `sidePanel` opens it there, and
 * going to a frame closes it, or for a moderator, bringing everyone there.
 */
export function setupFramesPanel(workspace: Workspace, controller: Controller, sidePanel: SidePanel): void {
  const { store } = workspace;
  const panel = $<HTMLElement>("#frames-panel");
  const list = $<HTMLOListElement>("#frames-list");
  const empty = $<HTMLElement>(".frames-empty");
  const toggle = $<HTMLButtonElement>("#frames-toggle");
  const showAll = $<HTMLButtonElement>("#frames-show-all");
  const bring = $<HTMLElement>("#frames-bring");
  const bringButton = $<HTMLButtonElement>("#frames-bring button");
  let frames: FrameItem[] = [];
  let entries: FrameEntry[] = [];
  let shownKey: string | undefined;
  let shownSession: string | undefined;
  let currentId: string | undefined;
  let pending = false;

  const isOpen = (): boolean => !panel.hidden;
  const userIsInList = (): boolean => panel.matches(":hover") || panel.contains(document.activeElement);

  const moderating = (): boolean => workspace.shared && workspace.facilitation.moderation.moderating;
  /** Frames are put in order for everyone, so on a shared board only by moderators. */
  const sortable = (): boolean => !workspace.facilitation.guided;
  const startId = (): string | undefined => startFrame(frames, workspace.facilitation.settings.settings.start)?.id;
  const hiddenIds = (): string[] => [...store.hiddenFrames].sort();
  const sessionKey = (): string => JSON.stringify([moderating(), sortable(), startId(), hiddenIds()]);

  /** An icon button beside a frame, whose label says what it does. */
  const iconButton = (name: "start" | "hide", entry: FrameEntry, label: string, path: string): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "frame-action";
    button.dataset[name] = entry.id;
    button.title = label;
    button.setAttribute("aria-label", label);
    const icon = svgElement("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" });
    icon.append(svgElement("path", { d: path }));
    button.append(icon);
    return button;
  };

  const hideButton = (entry: FrameEntry): HTMLButtonElement =>
    store.hiddenFrames.has(entry.id)
      ? iconButton("hide", entry, t("Show “{title}” to participants", entry), CLOSED_EYE)
      : iconButton("hide", entry, t("Hide what is in “{title}” from participants until you show it", entry), EYE);

  const startButton = (entry: FrameEntry): HTMLButtonElement =>
    entry.id === startId()
      ? iconButton("start", entry, t("People who join arrive at “{title}”. Click to clear.", entry), ARRIVAL)
      : iconButton("start", entry, t("Let people who join arrive at “{title}”", entry), ARRIVAL);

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
    li.dataset.frame = entry.id;
    if (sortable()) li.append(frameHandle());
    li.append(button);
    if (store.hiddenFrames.has(entry.id)) {
      li.classList.add("frame-hidden");
      if (!moderating()) title.textContent = t("{title} (hidden)", { title: entry.title });
    }
    if (entry.id === startId()) li.classList.add("frame-start");
    if (moderating()) li.append(startButton(entry), hideButton(entry));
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
    const focused = list.contains(document.activeElement) ? Object.entries((document.activeElement as HTMLElement).dataset)[0] : undefined;
    list.classList.toggle("sortable", sortable());
    list.replaceChildren(...entries.map(entryButton));
    if (focused) list.querySelector<HTMLButtonElement>(`button[data-${focused[0]}="${CSS.escape(focused[1]!)}"]`)?.focus();
    empty.hidden = entries.length > 0;
    showAll.hidden = !moderating() || store.hiddenFrames.size === 0;
    bring.hidden = !moderating() || entries.length === 0;
    panel.classList.toggle("moderating", moderating());
  };

  const renderCurrent = (): void => {
    const id = controller.viewport.frameInView();
    if (id === currentId) return;
    currentId = id;
    const follow = !userIsInList();
    const current = entries.find((entry) => entry.id === id);
    bringButton.title = current ? t("Bring everyone to “{title}”", { title: current.title }) : t("Bring everyone to what you see now");
    for (const button of list.querySelectorAll<HTMLButtonElement>("button[data-id]")) {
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
    if (sidePanel.small) return sidePanel.toggle();
    writeOpen(!isOpen());
    show(!isOpen());
    if (isOpen()) panel.focus({ preventScroll: true });
  };

  /** In larger windows the panel stays open beside the work, so Escape closes it only while the focus is in it. */
  const closeOnEscape = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || sidePanel.small) return;
    e.preventDefault();
    e.stopPropagation();
    toggleOpen();
    toggle.focus();
  };

  const showWhatApplies = (): void => {
    const open = sidePanel.small ? sidePanel.open : readOpen();
    if (open === isOpen()) return;
    show(open);
    if (open && sidePanel.small) panel.focus({ preventScroll: true });
  };

  const order = setupFrameOrder(list, {
    entries: () => entries,
    allowed: sortable,
    move: (id, before) => store.commit(moveFrame(store.items, id, before)),
    done: update,
  });

  const toggleStart = (id: string): void => {
    const cleared = id === startId();
    workspace.facilitation.settings.setStart(cleared ? undefined : id);
    const title = entries.find((entry) => entry.id === id)?.title ?? "";
    controller.notify(cleared ? t("People who join now arrive at the first frame") : t("People who join now arrive at “{title}”", { title }));
  };

  /** Tells a moderator once that going to a frame leaves the group where it is. */
  const tellMovedAlone = (): void => {
    if (read(TOLD_KEY)) return;
    write(TOLD_KEY, "told");
    controller.notify(t("Only you moved. “Bring everyone here” brings the group."));
  };

  /** Brings everyone to the frame this person is at, or to what they see when that is no frame. */
  const bringEveryone = (): void => {
    const { viewport } = controller;
    const id = viewport.frameInView();
    const item = id ? store.find(id) : undefined;
    if (item?.kind === "frame") {
      const { title } = frameOutline([item])[0]!;
      workspace.facilitation.gather(frameBox(item), true);
      controller.notify(
        store.hiddenFrames.has(item.id)
          ? t("Everyone is at “{title}”, but it is still hidden from participants", { title })
          : t("You brought everyone to “{title}”", { title }),
      );
    } else {
      workspace.facilitation.gather(viewport.visibleWorldBox());
      controller.notify(t("You centered everyone here"));
    }
    sidePanel.close();
  };

  list.addEventListener("click", (e) => {
    const start = (e.target as Element).closest<HTMLButtonElement>("button[data-start]")?.dataset.start;
    if (start) return toggleStart(start);
    const hide = (e.target as Element).closest<HTMLButtonElement>("button[data-hide]")?.dataset.hide;
    if (hide) return workspace.facilitation.settings.setHidden(hide, !store.hiddenFrames.has(hide));
    const id = (e.target as Element).closest<HTMLButtonElement>("button[data-id]")?.dataset.id;
    const item = id ? store.find(id) : undefined;
    if (item?.kind !== "frame") return;
    controller.viewport.goToFrame(item);
    if (moderating()) tellMovedAlone();
    else sidePanel.close();
  });
  bringButton.addEventListener("click", bringEveryone);
  showAll.addEventListener("click", () => workspace.facilitation.settings.showAll());
  toggle.addEventListener("click", toggleOpen);
  panel.addEventListener("keydown", closeOnEscape);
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
  sidePanel.onChange(showWhatApplies);
  showWhatApplies();
}
