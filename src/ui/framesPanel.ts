import { $, markActive } from "../dom";
import { read, write } from "../storage";
import type { Controller } from "../canvas/controller";
import { isTypingTarget } from "../canvas/keys";
import { frameItems, frameOutline, moveFrame, sameFrames, type FrameEntry } from "../board/frameIndex";
import { setupFrameActions } from "./frameActions";
import { setupFrameOrder } from "./frameOrder";
import { drawFrameRows, markCurrentRow } from "./frameRows";
import type { FrameItem } from "../board/model";
import { startFrame } from "../session/session";
import type { SidePanel } from "./sidePanel";
import type { Workspace } from "../board/workspace";

const OPEN_KEY = "tafel:frames-panel";

const entryKey = (entries: FrameEntry[]): string =>
  JSON.stringify(entries.map(({ id, title, color, depth }) => [id, title, color, depth]));

/** Whether the panel was left open. */
const readOpen = (): boolean => read(OPEN_KEY) === "open";
const writeOpen = (open: boolean): void => write(OPEN_KEY, open ? "open" : undefined);

/** Calls `run` on Shift F, except while someone types or a dialog is open. */
function onShiftF(run: () => void): void {
  window.addEventListener("keydown", (e) => {
    if (isTypingTarget(e.target) || document.querySelector("dialog[open]")) return;
    if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== "f") return;
    e.preventDefault();
    if (!e.repeat) run();
  });
}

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
  const sessionKey = (): string => JSON.stringify([moderating(), sortable(), startId(), [...store.hiddenFrames].sort()]);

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
    drawFrameRows(list, entries, { moderating: moderating(), sortable: sortable(), start: startId(), hidden: store.hiddenFrames });
    empty.hidden = entries.length > 0;
    actions.render(entries.length);
    panel.classList.toggle("moderating", moderating());
  };

  const renderCurrent = (): void => {
    const id = controller.viewport.frameInView();
    if (id === currentId) return;
    currentId = id;
    const current = entries.find((entry) => entry.id === id);
    actions.renderTarget(current?.title);
    markCurrentRow(list, id, !userIsInList());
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
    markActive(toggle, open);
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
  const actions = setupFrameActions(workspace, controller, {
    moderating,
    startId,
    titleOf: (id) => entries.find((entry) => entry.id === id)?.title ?? "",
    close: () => sidePanel.close(),
  });

  toggle.addEventListener("click", toggleOpen);
  panel.addEventListener("keydown", closeOnEscape);
  onShiftF(toggleOpen);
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
