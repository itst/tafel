import type { Workspace } from "../board/workspace";
import { $, setHidden, setText } from "../dom";
import { t } from "../i18n";
import {
  MAX_TIMER_MS,
  TIMER_QUICK_PICKS_MIN,
  addMinute,
  pauseTimer,
  remainingMs,
  resumeTimer,
  startTimer,
  stopTimer,
  type TimerState,
} from "./moderation";
import { setupTimerSound } from "./timerSound";
import { minutesButton } from "./writingDialog";

const TICK_MS = 250;
const WARNING_MS = 60_000;
const MINUTE_MS = 60_000;

const setFlag = (el: HTMLElement, name: string, on: boolean): void => {
  if (el.hasAttribute(name) !== on) el.toggleAttribute(name, on);
};

/** `m:ss` of `ms`, rounded up to whole seconds. */
function formatTimer(ms: number): string {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export type Timer = {
  openDialog: () => void;
  /** The time left on a timer that still counts, as text. */
  timeLeft: () => string | undefined;
  render: () => void;
};

type Options = {
  shared: () => boolean;
  moderating: () => boolean;
  /** After this person changed the timer. */
  changed: () => void;
  /** On every render: at each update, and several times a second while there is a timer, so others learn that it ran out. */
  ticked: () => void;
};

/** The timer in the strip with its buttons and sound, and the dialog that starts one. */
export function setupTimer(workspace: Workspace, options: Options): Timer {
  const timerBox = $<HTMLElement>("#timer");
  const display = $<HTMLElement>("#timer-display");
  const timerControls = $<HTMLElement>("#timer-controls");
  const timerButton = (name: string): HTMLButtonElement => $<HTMLButtonElement>(`#timer [data-timer="${name}"]`);
  const pauseButton = timerButton("pause");
  const resumeButton = timerButton("resume");
  const stopButton = timerButton("stop");
  const soundLabel = $<HTMLElement>(".timer-sound");
  const timerDialog = $<HTMLDialogElement>("#timer-dialog");
  const timerForm = $<HTMLFormElement>("#timer-dialog form");
  const minutesField = timerForm.elements.namedItem("minutes") as HTMLInputElement;
  const timerHint = $<HTMLElement>("#timer-dialog .hint");
  const sound = setupTimerSound();

  let ticker: ReturnType<typeof setInterval> | undefined;
  /** The timer and time left at the last update, to beep only when this client saw it run out. */
  let lastSeen: { id: string; left: number } | undefined;

  const render = (): void => {
    const owned = options.shared() ? workspace.facilitation.timer : undefined;
    setHidden(timerBox, owned === undefined);
    setHidden(soundLabel, owned === undefined);
    options.ticked();
    setText(
      timerHint,
      workspace.facilitation.writing
        ? t("Private writing gets this time limit: everyone's notes appear when the time is up.")
        : t("Everyone on this board sees the countdown."),
    );
    if (!owned) {
      clearInterval(ticker);
      ticker = undefined;
      lastSeen = undefined;
      return;
    }
    ticker ??= setInterval(render, TICK_MS);
    const { timer } = owned;
    const left = remainingMs(timer, Date.now());
    const ended = timer.state === "running" && left === 0;
    setText(display, formatTimer(left));
    setFlag(timerBox, "data-warning", !ended && left <= WARNING_MS);
    setFlag(timerBox, "data-ended", ended);
    if (ended && lastSeen?.id === timer.id && lastSeen.left > 0) sound.beep();
    lastSeen = { id: timer.id, left };
    setHidden(timerControls, !options.moderating());
    setHidden(pauseButton, timer.state !== "running" || ended);
    setHidden(resumeButton, timer.state !== "paused");
    setHidden(stopButton, workspace.facilitation.writing !== undefined);
  };

  /** Applies `change` to the visible timer, taking it over when another moderator owns it. */
  const changeTimer = (change: (timer: TimerState, now: number) => TimerState): void => {
    const owned = workspace.facilitation.timer;
    if (!options.moderating() || !owned) return;
    workspace.facilitation.setTimer(change(owned.timer, Date.now()));
    options.changed();
  };
  const timerActions: Record<string, (timer: TimerState, now: number) => TimerState> = {
    pause: pauseTimer,
    resume: resumeTimer,
    add: addMinute,
    stop: stopTimer,
  };
  timerControls.addEventListener("click", (e) => {
    const action = (e.target as Element).closest<HTMLElement>("[data-timer]")?.dataset.timer;
    const change = action ? timerActions[action] : undefined;
    if (change) changeTimer(change);
  });

  const picks = TIMER_QUICK_PICKS_MIN.map(minutesButton);
  /** Marks the quick pick that matches the minutes in the field, if any. */
  const markPick = (): void => {
    for (const button of picks) button.setAttribute("aria-pressed", String(Number(button.value) === minutesField.valueAsNumber));
  };
  for (const button of picks) {
    button.addEventListener("click", () => {
      minutesField.value = button.value;
      markPick();
    });
  }
  minutesField.addEventListener("input", markPick);
  $<HTMLElement>("#timer-picks").replaceChildren(...picks);
  minutesField.max = String(MAX_TIMER_MS / MINUTE_MS);
  const openDialog = (): void => {
    timerForm.reset();
    markPick();
    timerDialog.returnValue = "";
    timerDialog.showModal();
  };
  timerDialog.addEventListener("close", () => {
    const minutes = timerDialog.returnValue === "start" ? minutesField.valueAsNumber : NaN;
    if (!(minutes > 0) || !options.moderating()) return;
    workspace.facilitation.setTimer(startTimer(minutes * MINUTE_MS, Date.now()));
    options.changed();
  });

  /** The time left on a timer that still counts, not one that only blinks because it ran out. */
  const timeLeft = (): string | undefined => {
    const timer = workspace.facilitation.timer?.timer;
    const left = timer ? remainingMs(timer, Date.now()) : 0;
    return left > 0 ? formatTimer(left) : undefined;
  };

  return { openDialog, timeLeft, render };
}
