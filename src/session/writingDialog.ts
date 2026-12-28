import { $, frameOptions, setHidden, setText } from "../dom";
import { t } from "../i18n";
import { MAX_TIMER_MS, TIMER_QUICK_PICKS_MIN } from "./moderation";
import type { Workspace } from "../board/workspace";

const MINUTE_MS = 60_000;

/** A button that picks a number of minutes. */
export function minutesButton(minutes: number): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.value = String(minutes);
  button.textContent = t("{minutes} min", { minutes });
  return button;
}

/**
 * The dialog that starts private writing. `timeLeft` is the running timer's time as text: that timer becomes the time
 * limit, so there is none to choose. `update` follows the timer while the dialog is open.
 */
export function setupWritingDialog(
  workspace: Workspace,
  options: { timeLeft: () => string | undefined; viewedFrame: () => string | undefined; started: () => void },
): { open: () => void; update: () => void } {
  const dialog = $<HTMLDialogElement>("#writing-dialog");
  const form = $<HTMLFormElement>("#writing-dialog form");
  const minutes = form.elements.namedItem("minutes") as HTMLInputElement;
  const frame = form.elements.namedItem("frame") as HTMLSelectElement;
  const about = $<HTMLElement>("#writing-about");
  const limit = $<HTMLElement>("#writing-limit");
  const pickRow = $<HTMLElement>("#writing-picks");
  const minutesLabel = $<HTMLElement>("#writing-minutes");
  const unlimitedHint = $<HTMLElement>("#writing-unlimited");
  let unlimited = false;

  const noLimit = document.createElement("button");
  noLimit.type = "button";
  noLimit.textContent = t("No limit");
  const picks = TIMER_QUICK_PICKS_MIN.map(minutesButton);
  pickRow.append(...picks, noLimit);
  minutes.max = String(MAX_TIMER_MS / MINUTE_MS);

  const update = (): void => {
    if (!dialog.open) return;
    const left = options.timeLeft();
    const adopts = left !== undefined;
    setText(
      about,
      adopts
        ? t("The running timer becomes the time limit: everyone's notes appear when it runs out.")
        : t("Everyone writes on their own. Notes appear for everyone when you show them or the time is up."),
    );
    setText(limit, adopts ? t("Time limit: {time} left on the timer", { time: left }) : t("Time limit"));
    setHidden(pickRow, adopts);
    setHidden(minutesLabel, adopts || unlimited);
    setHidden(unlimitedHint, adopts || !unlimited);
    minutes.disabled = adopts || unlimited;
    for (const button of picks) button.setAttribute("aria-pressed", String(!unlimited && Number(button.value) === minutes.valueAsNumber));
    noLimit.setAttribute("aria-pressed", String(unlimited));
  };
  for (const button of [...picks, noLimit]) {
    button.addEventListener("click", () => {
      unlimited = button === noLimit;
      if (!unlimited) minutes.value = button.value;
      update();
    });
  }
  minutes.addEventListener("input", update);

  dialog.addEventListener("close", () => {
    if (dialog.returnValue !== "start") return;
    const chosen = minutes.valueAsNumber;
    workspace.facilitation.startWriting(frame.value || undefined, !unlimited && chosen > 0 ? chosen * MINUTE_MS : undefined);
    options.started();
  });

  const open = (): void => {
    form.reset();
    unlimited = false;
    frame.replaceChildren(...frameOptions(workspace.store.items));
    frame.value = options.viewedFrame() ?? "";
    dialog.returnValue = "";
    dialog.showModal();
    update();
  };
  return { open, update };
}
