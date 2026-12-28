import { $ } from "../dom";
import { read, write } from "../storage";

const SOUND_KEY = "tafel:timer-sound";
const BEEP_HZ = 880;
const BEEP_S = 0.35;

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

/** The sound switch in the strip, whose choice this browser keeps. `beep` does nothing while the sound is off. */
export function setupTimerSound(): { beep: () => void } {
  const soundBox = $<HTMLInputElement>("#timer-sound");
  const beeper = createBeeper();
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

  return {
    beep: () => {
      if (soundOn) beeper.beep();
    },
  };
}
