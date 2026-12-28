import type { Controller } from "../canvas/controller";
import { latestPerFrame } from "../frameBatch";
import { setupMenu } from "../ui/menu";
import type { Renderer } from "../canvas/render";
import { servedByServer } from "../sharing/sync";
import { $, setHidden, setText } from "../dom";
import { obstacles, type Activity } from "./activities";
import { TOOLSETS, toolsetName, type ToolsetName } from "./toolset";
import { arrangeGrid, spreadInFrame } from "../board/arrange";
import { notesToSpread } from "./writing";
import { setupNextStep } from "./nextStepUi";
import { setupVoting } from "./votingUi";
import { setupFollowing } from "./followModerator";
import { setupTimer } from "./timerUi";
import { setupWritingDialog } from "./writingDialog";
import { setupWriting } from "./writingUi";
import { measureSessionStrip } from "./sessionStrip";
import type { Workspace } from "../board/workspace";
import { t } from "../i18n";

/** Moderation toggle, list of moderators, the Guide menu, and the strip with timer, private writing and voting; only on shared, relay-served boards. */
export function setupModeration(workspace: Workspace, renderer: Renderer, controller: Controller): void {
  const moderationButton = $<HTMLButtonElement>("#moderation-button");
  const moderators = $<HTMLElement>("#moderators");
  const moderatorsFull = $<HTMLElement>("#moderators .moderators-full");
  const moderatorsShort = $<HTMLElement>("#moderators .moderators-short");
  const moderationMenuItem = $<HTMLButtonElement>("#moderation-menu-item");
  const sessionMenu = $<HTMLElement>("#session");
  setupMenu($<HTMLButtonElement>("#session-button"), $<HTMLElement>("#session-menu"));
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
  const following = setupFollowing(workspace, controller, shared);
  const writing = setupWriting(workspace, controller, { shared, moderating, began: following.followWriting });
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

  $<HTMLButtonElement>("#spread-item").addEventListener("click", () => {
    const frame = controller.viewport.frameInView();
    const ids = notesToSpread(store.items, frame);
    if (ids.size < 2) return controller.notify(t("There are no notes to spread out here"));
    store.commit(frame === undefined ? arrangeGrid(store.items, ids) : spreadInFrame(store.items, ids, frame));
  });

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
    following.followGather();
    writing.render();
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
