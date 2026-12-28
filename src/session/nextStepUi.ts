import type { Controller } from "../canvas/controller";
import { $, option, setText } from "../dom";
import { frameOutline } from "../board/frameIndex";
import { t, tn } from "../i18n";
import { whenChanged } from "../memo";
import type { Item } from "../board/model";
import { nextFrame, selectedStickies, stepButtonCount, stickiesInFrame } from "./nextStep";
import type { Renderer } from "../canvas/render";
import type { Workspace } from "../board/workspace";

/** The value of *From* that stands for the selected stickies; every other value is a frame's id. */
const SELECTION = "";

/**
 * "Copy stickies to next step…": the menu item, the button on the frame in view, and the dialog both open. Returns what to call when the board, the session or
 * this person's moderation changed.
 */
export function setupNextStep(
  workspace: Pick<Workspace, "store" | "facilitation">,
  controller: Controller,
  renderer: Renderer,
  moderating: () => boolean,
): () => void {
  const { store } = workspace;
  const menuItem = $<HTMLButtonElement>("#next-step-item");
  const dialog = $<HTMLDialogElement>("#next-step-dialog");
  const form = $<HTMLFormElement>("#next-step-dialog form");
  const from = form.elements.namedItem("from") as HTMLSelectElement;
  const to = form.elements.namedItem("to") as HTMLSelectElement;
  const hint = $<HTMLElement>("#next-step-dialog .hint");
  const copyButton = $<HTMLButtonElement>('#next-step-dialog button[value="copy"]');
  /** The frame this person was looking at when the dialog opened. */
  let viewed: string | undefined;

  /** Why stickies cannot be copied now, if they cannot. */
  const obstacle = (): string | undefined => {
    if (workspace.facilitation.writing) return t("End private writing first: not everyone's notes have arrived yet");
    if (workspace.facilitation.voting.round) return t("End the vote first: locked stickies cannot be voted on");
    return undefined;
  };

  const chosenStickies = (): Set<string> =>
    from.value === SELECTION ? selectedStickies(store.items, store.selection, to.value) : stickiesInFrame(store.items, from.value, to.value);

  const showCount = (): void => {
    const count = chosenStickies().size;
    setText(
      hint,
      count === 0
        ? t("There are no stickies to copy here")
        : tn(count, "1 sticky. The original stays here, locked.", "{count} stickies. The originals stay here, locked."),
    );
    copyButton.disabled = count === 0;
  };

  /** Offers every frame but the one copied from, starting with the one after it. */
  const offerTargets = (): void => {
    const source = from.value === SELECTION ? viewed : from.value;
    const targets = frameOutline(store.items).filter(({ id }) => id !== from.value);
    to.replaceChildren(option("", t("Choose a frame")), ...targets.map(({ id, title }) => option(id, title)));
    to.value = (source !== undefined && nextFrame(store.items, source)) || "";
    showCount();
  };

  /** Opens the dialog for the frame `source`, else for the selected stickies, else for the frame in view. */
  const open = (source?: string): void => {
    if (!moderating()) return;
    controller.finishEditing();
    const frames = frameOutline(store.items);
    const reason = obstacle() ?? (frames.length < 2 ? t("Add a frame for the next step first") : undefined);
    if (reason) return controller.notify(reason);
    viewed = controller.viewport.frameInView() ?? frames[0].id;
    const selected = selectedStickies(store.items, store.selection).size > 0;
    from.replaceChildren(...(selected ? [option(SELECTION, t("Selected stickies"))] : []), ...frames.map(({ id, title }) => option(id, title)));
    from.value = source ?? (selected ? SELECTION : viewed);
    offerTargets();
    dialog.returnValue = "";
    dialog.showModal();
  };

  const copy = (): void => {
    const reason = obstacle();
    if (reason) return controller.notify(reason);
    const frames = new Map(frameOutline(store.items).map(({ id, title }) => [id, title]));
    const frame = frames.get(to.value);
    if (frame === undefined || (from.value !== SELECTION && !frames.has(from.value))) return controller.notify(t("That frame is no longer on the board"));
    const stickies = chosenStickies();
    if (stickies.size === 0) return controller.notify(t("There are no stickies to copy here"));
    const result = controller.copyStickies(stickies, to.value, from.value === SELECTION ? viewed : from.value);
    if (!result) return;
    controller.notify(tn(result.copied, "1 sticky copied to {frame}", "{count} stickies copied to {frame}", { frame }));
    if (result.outside > 0) controller.notify(tn(result.outside, "1 did not fit and lies below the frame", "{count} did not fit and lie below the frame"));
  };

  menuItem.addEventListener("click", () => open());
  from.addEventListener("change", offerTargets);
  to.addEventListener("change", showCount);
  dialog.addEventListener("close", () => {
    if (dialog.returnValue === "copy" && to.value !== "" && moderating()) copy();
  });

  const layer = renderer.stepButtonLayer;
  for (const type of ["pointerdown", "dblclick", "contextmenu"]) layer.addEventListener(type, (e) => e.stopPropagation());
  layer.addEventListener("pointerdown", (e) => e.preventDefault());
  layer.addEventListener("click", (e) => {
    e.stopPropagation();
    const frame = (e.target as Element).closest("[data-step-button]")?.getAttribute("data-step-button");
    if (frame) open(frame);
  });

  let count = 0;
  /** Counts only when the board or the frame in view changed, so a pan costs no look at every item's place. */
  const countStickies = whenChanged((items: Item[], frame: string | undefined) => {
    count = stepButtonCount(items, frame);
  });
  const updateButton = (): void => {
    if (!moderating() || obstacle() !== undefined || controller.isEditingText() || store.dragging) return renderer.setStepButton(undefined);
    const frame = controller.viewport.frameInView();
    countStickies(store.items, frame);
    renderer.setStepButton(frame !== undefined && count > 0 ? { frame, count } : undefined);
  };
  let editing = false;
  controller.onFormatsChange(() => {
    if (editing === controller.isEditingText()) return;
    editing = !editing;
    updateButton();
  });

  const update = (): void => {
    updateButton();
    const disabled = String(obstacle() !== undefined);
    if (menuItem.getAttribute("aria-disabled") !== disabled) menuItem.setAttribute("aria-disabled", disabled);
    if (!dialog.open) return;
    if (moderating()) showCount();
    else dialog.close("cancel");
  };
  update();
  return update;
}
