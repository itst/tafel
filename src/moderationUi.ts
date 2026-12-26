import type { Controller } from "./controller";
import { latestPerFrame } from "./frameBatch";
import { gatherToFollow } from "./gather";
import { setupMenu } from "./menu";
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
import type { Renderer } from "./render";
import { servedByServer } from "./sync";
import { $, frameOptions, setHidden, setText } from "./dom";
import { TOOLSETS, toolsetName, type ToolsetName } from "./toolset";
import { arrangeGrid, spreadInFrame } from "./arrange";
import { frameItems } from "./frameIndex";
import { frameBox } from "./model";
import { JUMP_MAX_ZOOM, READABLE_ZOOM } from "./fit";
import { sameBox } from "./ops";
import { notesToSpread, type WritingPhase } from "./writing";
import { read, write } from "./storage";
import { setupNextStep } from "./nextStepUi";
import { setupVotingPanel } from "./votingUi";
import type { SidePanels } from "./sidePanels";
import { measureSessionStrip } from "./sessionStrip";
import { MAX_CLOCK_SKEW_MS } from "./facilitation";
import type { Workspace } from "./workspace";
import { t } from "./i18n";

const SOUND_KEY = "tafel:timer-sound";
const TICK_MS = 250;
const WARNING_MS = 60_000;
const MINUTE_MS = 60_000;
const BEEP_HZ = 880;
const BEEP_S = 0.35;
const SEEN_GATHERS_PREFIX = "tafel:gathers:";
const MAX_SEEN_GATHERS = 20;
const GATHER_MAX_ZOOM = 4;

const setFlag = (el: HTMLElement, name: string, on: boolean): void => {
  if (el.hasAttribute(name) !== on) el.toggleAttribute(name, on);
};

/** `m:ss` of `ms`, rounded up to whole seconds. */
export function formatTimer(ms: number): string {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const readSound = (): boolean => read(SOUND_KEY) === "on";
const writeSound = (on: boolean): void => write(SOUND_KEY, on ? "on" : undefined);

/** A short beep; the audio context is created and resumed on a user gesture, as browsers require. */
function createBeeper(): { unlock: () => Promise<boolean>; beep: () => void } {
  let audio: AudioContext | undefined;
  /** True once the context runs; false while the browser still holds it back (no user gesture yet). */
  const unlock = async (): Promise<boolean> => {
    audio ??= new AudioContext();
    if (audio.state === "suspended") {
      try {
        await audio.resume();
      } catch {
        return false;
      }
    }
    return audio.state === "running";
  };
  const beep = (): void => {
    if (!audio || audio.state !== "running") return;
    const at = audio.currentTime;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = BEEP_HZ;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + BEEP_S);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + BEEP_S);
  };
  return { unlock, beep };
}

/** Moderation toggle, list of moderators, the shared timer and the voting panel; only on shared, relay-served boards. */
export function setupModeration(workspace: Workspace, renderer: Renderer, controller: Controller, sidePanels: SidePanels): void {
  const moderationButton = $<HTMLButtonElement>("#moderation-button");
  const moderators = $<HTMLElement>("#moderators");
  const moderatorsFull = $<HTMLElement>("#moderators .moderators-full");
  const moderatorsShort = $<HTMLElement>("#moderators .moderators-short");
  const moderationMenuItem = $<HTMLButtonElement>("#moderation-menu-item");
  const sessionMenu = $<HTMLElement>("#session");
  setupMenu($<HTMLButtonElement>("#session-button"), $<HTMLElement>("#session-menu"));
  const timerMenuItem = $<HTMLButtonElement>("#timer-menu-item");
  const timerBox = $<HTMLElement>("#timer");
  const display = $<HTMLElement>("#timer-display");
  const timerControls = $<HTMLElement>("#timer-controls");
  const timerButton = (name: string): HTMLButtonElement => $<HTMLButtonElement>(`#timer [data-timer="${name}"]`);
  const pauseButton = timerButton("pause");
  const resumeButton = timerButton("resume");
  const soundBox = $<HTMLInputElement>("#timer-sound");
  const startButton = $<HTMLButtonElement>("#timer-start");
  const timerDialog = $<HTMLDialogElement>("#timer-dialog");
  const timerForm = $<HTMLFormElement>("#timer-dialog form");
  const minutesField = timerForm.elements.namedItem("minutes") as HTMLInputElement;
  const privateField = timerForm.elements.namedItem("private") as HTMLInputElement;
  const writingBar = $<HTMLElement>("#writing");
  const writingText = $<HTMLElement>("#writing-text");
  const writingShort = $<HTMLElement>("#writing-short");
  const writingEnd = $<HTMLButtonElement>("#writing-end");
  const guide = $<HTMLElement>("#guide");
  const store = workspace.store;
  const beeper = createBeeper();

  const shared = (): boolean => servedByServer() && workspace.current.keys !== undefined;
  const moderating = (): boolean => shared() && workspace.facilitation.moderation.moderating;

  let update = (): void => {};
  const batch = latestPerFrame<void>(() => update());
  const schedule = (): void => batch.push();
  const updateVoting = setupVotingPanel(workspace, renderer, schedule, sidePanels, () => controller.viewport.frameInView());
  sidePanels.onChange(schedule);
  measureSessionStrip();
  const updateNextStep = setupNextStep(workspace, controller, renderer, moderating);

  // Timer

  let soundOn = readSound();
  soundBox.checked = soundOn;
  /**
   * Browsers allow audio only after a user gesture; a touch `pointerdown` does not count, `pointerup` and `click` do.
   * Listens in the capture phase so other handlers stopping propagation cannot hide the gesture.
   */
  const GESTURES = ["pointerdown", "pointerup", "click", "keydown"] as const;
  let listening = false;
  const unlockOnGesture = (): void => {
    if (!soundOn) return;
    void beeper.unlock().then((running) => {
      if (running) stopListening();
    });
  };
  const stopListening = (): void => {
    if (!listening) return;
    listening = false;
    for (const type of GESTURES) document.removeEventListener(type, unlockOnGesture, true);
  };
  const listenForGesture = (): void => {
    if (listening) return;
    listening = true;
    for (const type of GESTURES) document.addEventListener(type, unlockOnGesture, true);
  };
  if (soundOn) listenForGesture();
  soundBox.addEventListener("change", () => {
    soundOn = soundBox.checked;
    writeSound(soundOn);
    if (!soundOn) return stopListening();
    listenForGesture();
    unlockOnGesture();
  });

  let ticker: ReturnType<typeof setInterval> | undefined;
  /** The timer and time left at the last update, to beep only when this client saw it run out. */
  let lastSeen: { id: string; left: number } | undefined;

  const renderTimer = (): void => {
    const owned = shared() ? workspace.facilitation.timer : undefined;
    const cannotStart = !moderating() || owned !== undefined;
    setHidden(startButton, cannotStart);
    setHidden(timerMenuItem, cannotStart);
    setHidden(timerBox, owned === undefined);
    if (!owned) {
      clearInterval(ticker);
      ticker = undefined;
      lastSeen = undefined;
      return;
    }
    ticker ??= setInterval(renderTimer, TICK_MS);
    const { timer } = owned;
    const left = remainingMs(timer, Date.now());
    const ended = timer.state === "running" && left === 0;
    setText(display, formatTimer(left));
    setFlag(timerBox, "data-warning", !ended && left <= WARNING_MS);
    setFlag(timerBox, "data-ended", ended);
    if (ended && soundOn && lastSeen?.id === timer.id && lastSeen.left > 0) beeper.beep();
    lastSeen = { id: timer.id, left };
    setHidden(timerControls, !moderating());
    setHidden(pauseButton, timer.state !== "running" || ended);
    setHidden(resumeButton, timer.state !== "paused");
  };

  /** Applies `change` to the visible timer, taking it over when another moderator owns it. */
  const changeTimer = (change: (timer: TimerState, now: number) => TimerState): void => {
    const owned = workspace.facilitation.timer;
    if (!moderating() || !owned) return;
    workspace.facilitation.setTimer(change(owned.timer, Date.now()));
    schedule();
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

  const picks = TIMER_QUICK_PICKS_MIN.map((minutes) => {
    const button = document.createElement("button");
    button.type = "button";
    button.value = String(minutes);
    button.textContent = t("{minutes} min", { minutes });
    return button;
  });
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
  const frameLabel = $<HTMLElement>("#timer-frame");
  const frameField = timerForm.elements.namedItem("frame") as HTMLSelectElement;
  privateField.addEventListener("change", () => setHidden(frameLabel, !privateField.checked));
  const openTimerDialog = (): void => {
    if (!moderating()) return;
    timerForm.reset();
    markPick();
    frameField.replaceChildren(...frameOptions(store.items));
    frameField.value = controller.viewport.frameInView() ?? "";
    setHidden(frameLabel, true);
    privateField.disabled = workspace.facilitation.voting.round !== undefined;
    timerDialog.returnValue = "";
    timerDialog.showModal();
  };
  startButton.addEventListener("click", openTimerDialog);
  timerMenuItem.addEventListener("click", openTimerDialog);
  timerDialog.addEventListener("close", () => {
    const minutes = timerDialog.returnValue === "start" ? minutesField.valueAsNumber : NaN;
    if (!(minutes > 0) || !moderating()) return;
    workspace.facilitation.setTimer(startTimer(minutes * MINUTE_MS, Date.now()));
    if (privateField.checked) workspace.facilitation.startWriting(frameField.value || undefined);
    schedule();
  });

  // Private writing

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

  // Moderation mode and moderators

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
    if (!timerDialog.open || on) return;
    timerDialog.close("cancel");
  };

  // Guiding participants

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
    renderTimer();
    updateVoting(shared(), moderating());
    updateNextStep();
  };

  workspace.onChange(schedule);
  workspace.onModerationChange(schedule);
  workspace.onSettingsChange(schedule);
  store.subscribe(schedule);
  update();
}
