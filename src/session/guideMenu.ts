import { arrangeGrid, spreadInFrame } from "../board/arrange";
import type { Workspace } from "../board/workspace";
import type { Controller } from "../canvas/controller";
import { $, setHidden, setText } from "../dom";
import { t } from "../i18n";
import { setupMenu } from "../ui/menu";
import { obstacles, type Activity } from "./activities";
import { TOOLSETS, toolsetName, type ToolsetName } from "./toolset";
import { notesToSpread } from "./writing";

export type GuideMenu = {
  /** Whether the menu shows, the layout lock and the chosen tools. */
  render: () => void;
  /** Says in the menu why something cannot start now, and closes its dialog when that happens meanwhile. */
  renderStarts: () => void;
};

type Options = {
  moderating: () => boolean;
  /** Whether a timer still counts, not one that only blinks because it ran out. */
  timerCounts: () => boolean;
  /** Opens the dialog that starts an activity. */
  open: Record<Activity, () => void>;
};

/** The Guide menu of a moderator, except "Copy stickies to next step", which `nextStepUi.ts` has. */
export function setupGuideMenu(workspace: Workspace, controller: Controller, options: Options): GuideMenu {
  const guide = $<HTMLElement>("#guide");
  const store = workspace.store;

  const starts: { activity: Activity; item: HTMLButtonElement; dialog: HTMLDialogElement; open: () => void }[] = (
    ["timer", "writing", "vote"] as const
  ).map((activity) => ({ activity, open: options.open[activity], item: $(`#start-${activity}`), dialog: $(`#${activity}-dialog`) }));
  const found = (): ReturnType<typeof obstacles> => {
    const { writing, voting: votes } = workspace.facilitation;
    return obstacles({ timer: options.timerCounts(), writing: writing !== undefined, vote: votes.round !== undefined });
  };
  for (const { activity, item, open } of starts) {
    item.addEventListener("click", (e) => {
      if (found()[activity]) e.stopPropagation();
      else if (options.moderating()) open();
    });
  }
  const renderStarts = (): void => {
    const reasons = options.moderating() ? found() : {};
    for (const { activity, item, dialog } of starts) {
      const reason = reasons[activity];
      const disabled = String(reason !== undefined);
      if (item.getAttribute("aria-disabled") !== disabled) item.setAttribute("aria-disabled", disabled);
      const why = item.querySelector("small")!;
      setText(why, reason ?? "");
      setHidden(why, reason === undefined);
      if (dialog.open && (reason !== undefined || !options.moderating())) dialog.close("cancel");
    }
  };

  $<HTMLButtonElement>("#spread-item").addEventListener("click", () => {
    const frame = controller.viewport.frameInView();
    const ids = notesToSpread(store.items, frame);
    if (ids.size < 2) return controller.notify(t("There are no notes to spread out here"));
    store.commit(frame === undefined ? arrangeGrid(store.items, ids) : spreadInFrame(store.items, ids, frame));
  });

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

  const render = (): void => {
    setHidden(guide, !options.moderating());
    setHidden(guideMenuItem, !options.moderating());
    const { layoutLocked } = workspace.facilitation.settings.settings;
    if (layoutLockItem.getAttribute("aria-checked") !== String(layoutLocked)) layoutLockItem.setAttribute("aria-checked", String(layoutLocked));
    const chosen = toolsetName(workspace.facilitation.settings.settings.tools);
    for (const item of toolsetItems) {
      const checked = String(item.dataset.toolset === chosen);
      if (item.getAttribute("aria-checked") !== checked) item.setAttribute("aria-checked", checked);
    }
  };

  return { render, renderStarts };
}
