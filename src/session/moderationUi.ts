import type { Controller } from "../canvas/controller";
import { latestPerFrame } from "../frameBatch";
import { gatherToFollow } from "./gather";
import { setupMenu } from "../ui/menu";
import type { Renderer } from "../canvas/render";
import { servedByServer } from "../sharing/sync";
import { $, setHidden, setText } from "../dom";
import { obstacles, type Activity } from "./activities";
import { TOOLSETS, toolsetName, type ToolsetName } from "./toolset";
import { arrangeGrid, spreadInFrame } from "../board/arrange";
import { frameItems } from "../board/frameIndex";
import { frameBox } from "../board/model";
import { JUMP_MAX_ZOOM, READABLE_ZOOM } from "../canvas/fit";
import { sameBox } from "../board/ops";
import { notesToSpread, type WritingPhase } from "./writing";
import { read, write } from "../storage";
import { setupNextStep } from "./nextStepUi";
import { setupVoting } from "./votingUi";
import { setupTimer } from "./timerUi";
import { setupWritingDialog } from "./writingDialog";
import { measureSessionStrip } from "./sessionStrip";
import { MAX_CLOCK_SKEW_MS } from "./facilitation";
import type { Workspace } from "../board/workspace";
import { t } from "../i18n";

const SEEN_GATHERS_PREFIX = "tafel:gathers:";
const MAX_SEEN_GATHERS = 20;
const GATHER_MAX_ZOOM = 4;

/** Moderation toggle, list of moderators, the Guide menu, and the strip with timer, private writing and voting; only on shared, relay-served boards. */
export function setupModeration(workspace: Workspace, renderer: Renderer, controller: Controller): void {
  const moderationButton = $<HTMLButtonElement>("#moderation-button");
  const moderators = $<HTMLElement>("#moderators");
  const moderatorsFull = $<HTMLElement>("#moderators .moderators-full");
  const moderatorsShort = $<HTMLElement>("#moderators .moderators-short");
  const moderationMenuItem = $<HTMLButtonElement>("#moderation-menu-item");
  const sessionMenu = $<HTMLElement>("#session");
  setupMenu($<HTMLButtonElement>("#session-button"), $<HTMLElement>("#session-menu"));
  const writingBar = $<HTMLElement>("#writing");
  const writingText = $<HTMLElement>("#writing-text");
  const writingShort = $<HTMLElement>("#writing-short");
  const writingEnd = $<HTMLButtonElement>("#writing-end");
  const guide = $<HTMLElement>("#guide");
  const store = workspace.store;


  const shared = (): boolean => servedByServer() && workspace.current.keys !== undefined;
  const moderating = (): boolean => shared() && workspace.facilitation.moderation.moderating;

  let update = (): void => {};
  const batch = latestPerFrame<void>(() => update());
  const schedule = (): void => batch.push();
  const viewedFrame = (): string | undefined => controller.viewport.frameInView();
  const voting = setupVoting(workspace, renderer, schedule, viewedFrame);
  measureSessionStrip();
  const updateNextStep = setupNextStep(workspace, controller, renderer, moderating);

  const timer = setupTimer(workspace, {
    shared,
    moderating,
    changed: schedule,
    ticked: () => {
      renderStarts();
      writingDialog.update();
    },
  });
  const writingDialog = setupWritingDialog(workspace, { timeLeft: timer.timeLeft, viewedFrame, started: schedule });
  const starts: { activity: Activity; item: HTMLButtonElement; dialog: HTMLDialogElement; open: () => void }[] = (
    [
      ["timer", timer.openDialog],
      ["writing", writingDialog.open],
      ["vote", voting.openDialog],
    ] as const
  ).map(([activity, open]) => ({ activity, open, item: $(`#start-${activity}`), dialog: $(`#${activity}-dialog`) }));
  const found = (): ReturnType<typeof obstacles> => {
    const { writing, voting: votes } = workspace.facilitation;
    return obstacles({ timer: timer.timeLeft() !== undefined, writing: writing !== undefined, vote: votes.round !== undefined });
  };
  for (const { activity, item, open } of starts) {
    item.addEventListener("click", (e) => {
      if (found()[activity]) e.stopPropagation();
      else if (moderating()) open();
    });
  }
  /** Says in the menu why something cannot start now, and closes its dialog when that happens meanwhile. */
  const renderStarts = (): void => {
    const reasons = moderating() ? found() : {};
    for (const { activity, item, dialog } of starts) {
      const reason = reasons[activity];
      const disabled = String(reason !== undefined);
      if (item.getAttribute("aria-disabled") !== disabled) item.setAttribute("aria-disabled", disabled);
      const why = item.querySelector("small")!;
      setText(why, reason ?? "");
      setHidden(why, reason === undefined);
      if (dialog.open && (reason !== undefined || !moderating())) dialog.close("cancel");
    }
  };

  writingEnd.addEventListener("click", () => workspace.facilitation.endWriting());
  $<HTMLButtonElement>("#spread-item").addEventListener("click", () => {
    const frame = controller.viewport.frameInView();
    const ids = notesToSpread(store.items, frame);
    if (ids.size < 2) return controller.notify(t("There are no notes to spread out here"));
    store.commit(frame === undefined ? arrangeGrid(store.items, ids) : spreadInFrame(store.items, ids, frame));
  });

  /** The phase at the last update, to tell people when it ends. */
  let lastPhase: { board: string; id: string } | undefined;
  const renderWriting = (): void => {
    const phase = shared() ? workspace.facilitation.writing : undefined;
    const on = moderating();
    setHidden(writingBar, !phase);
    setHidden(writingEnd, !phase || !on);
    if (phase) {
      setText(writingText, on ? t("Private writing") : t("Your changes stay private until the moderator shows everyone's notes"));
      setText(writingShort, on ? t("Private writing") : t("Only you see your notes"));
    }
    const board = workspace.current.id;
    if (lastPhase?.board === board && !phase) {
      controller.notify(on ? t("Everyone's notes are shown now. Guide ▾ has Spread out notes") : t("Everyone's notes are shown now"));
    }
    if (phase && !on && lastPhase?.id !== phase.id) followWriting(phase);
    lastPhase = phase ? { board, id: phase.id } : undefined;
  };

  const toggleModeration = (): void => {
    if (!shared()) return;
    workspace.facilitation.setModerating(!workspace.facilitation.moderation.moderating);
    schedule();
  };
  moderationButton.addEventListener("click", toggleModeration);
  moderationMenuItem.addEventListener("click", toggleModeration);

  const renderModeration = (): void => {
    const isShared = shared();
    const on = moderating();
    setHidden(moderationButton, !isShared);
    setText(moderationButton, on ? t("Moderating") : t("Moderate"));
    moderationButton.classList.toggle("active", on);
    if (moderationButton.getAttribute("aria-pressed") !== String(on)) moderationButton.setAttribute("aria-pressed", String(on));
    const names = [...(on ? [t("you")] : []), ...store.peers.filter((peer) => peer.moderating).map((peer) => peer.name)];
    setHidden(moderationMenuItem, !isShared);
    setHidden(sessionMenu, !isShared);
    setText(moderationMenuItem, on ? t("Stop moderating") : t("Moderate"));
    const listed = { names: names.join(", ") };
    const locked = workspace.facilitation.settings.settings.layoutLocked;
    const full = names.length === 0 ? "" : locked ? t("Moderation: {names} · Layout locked", listed) : t("Moderation: {names}", listed);
    setHidden(moderators, !isShared || names.length === 0);
    setText(moderatorsFull, full);
    setText(moderatorsShort, names.length > 1 ? `M${names.length}` : "M");
    if (moderators.title !== full) moderators.title = full;
  };

  const guideButton = $<HTMLButtonElement>("#guide-button");
  const guideMenuItem = $<HTMLButtonElement>("#guide-menu-item");
  setupMenu(guideButton, $<HTMLElement>("#guide-menu"));
  guideMenuItem.addEventListener("click", () => guideButton.click());
  $<HTMLButtonElement>("#gather-item").addEventListener("click", () => {
    workspace.facilitation.gather(controller.viewport.visibleWorldBox());
    controller.notify(t("You centered everyone here"));
  });

  const layoutLockItem = $<HTMLButtonElement>("#layout-lock-item");
  layoutLockItem.addEventListener("click", () => workspace.facilitation.settings.setLayoutLocked(!workspace.facilitation.settings.settings.layoutLocked));

  const toolsetItems = [...guide.querySelectorAll<HTMLButtonElement>("[data-toolset]")];
  for (const item of toolsetItems) {
    item.addEventListener("click", () => workspace.facilitation.settings.setTools(TOOLSETS[item.dataset.toolset as ToolsetName]));
  }

  const seenGathersKey = (): string => SEEN_GATHERS_PREFIX + workspace.current.id;
  const seenGathers = (): string[] => {
    try {
      const parsed: unknown = JSON.parse(read(seenGathersKey(), "session") ?? "[]");
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  };
  /** Brings a participant to the frame of a writing phase once, as a gather does. */
  const followWriting = (phase: WritingPhase): void => {
    const seen = seenGathers();
    const frame = phase.frame === undefined ? undefined : store.find(phase.frame);
    if (seen.includes(phase.id) || frame?.kind !== "frame" || controller.isEditingText()) return;
    write(seenGathersKey(), JSON.stringify([...seen, phase.id].slice(-MAX_SEEN_GATHERS)), "session");
    controller.viewport.goToFrame(frame, READABLE_ZOOM);
  };

  /** Moves the view to a moderator's gather once; waits while a label is being edited, so typing is not interrupted. */
  const followGather = (): void => {
    if (!shared() || controller.isEditingText()) return;
    const seen = seenGathers();
    const gather = gatherToFollow(store.peers, new Set(seen), Date.now(), MAX_CLOCK_SKEW_MS);
    if (!gather) return;
    write(seenGathersKey(), JSON.stringify([...seen, gather.id].slice(-MAX_SEEN_GATHERS)), "session");
    const frame = gather.frame ? frameItems(store.items).find((item) => sameBox(frameBox(item), gather.box)) : undefined;
    if (frame) controller.viewport.goToFrame(frame, READABLE_ZOOM);
    else if (gather.frame) controller.viewport.fitBox(gather.box, JUMP_MAX_ZOOM, READABLE_ZOOM);
    else controller.viewport.fitBox(gather.box, GATHER_MAX_ZOOM);
    const from = store.peers.find((peer) => peer.gather?.id === gather.id);
    if (gather.frame) controller.notify(from ? t("{name} brought everyone here", { name: from.name }) : t("A moderator brought everyone here"));
    else controller.notify(from ? t("{name} centered everyone here", { name: from.name }) : t("A moderator centered everyone here"));
  };

  update = (): void => {
    setHidden(guide, !moderating());
    setHidden(guideMenuItem, !moderating());
    const { layoutLocked } = workspace.facilitation.settings.settings;
    if (layoutLockItem.getAttribute("aria-checked") !== String(layoutLocked)) layoutLockItem.setAttribute("aria-checked", String(layoutLocked));
    const chosen = toolsetName(workspace.facilitation.settings.settings.tools);
    for (const item of toolsetItems) {
      const checked = String(item.dataset.toolset === chosen);
      if (item.getAttribute("aria-checked") !== checked) item.setAttribute("aria-checked", checked);
    }
    followGather();
    renderWriting();
    renderModeration();
    timer.render();
    voting.update(shared(), moderating());
    updateNextStep();
  };

  workspace.onChange(schedule);
  workspace.onModerationChange(schedule);
  workspace.onSettingsChange(schedule);
  store.subscribe(schedule);
  update();
}
