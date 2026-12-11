import { newId } from "./model";
import { isItemId, peerName } from "./sanitize";

export type TimerState = { id: string; changedAt: number; durationMs: number } & (
  | { state: "running"; endsAt: number }
  | { state: "paused"; remainingMs: number }
  | { state: "stopped" }
);

export type ModerationPresence = { moderating: boolean; timer?: TimerState };
export type OwnedTimer = { clientId: number; timer: TimerState };

export const MAX_TIMER_MS = 99 * 60_000;
export const TIMER_QUICK_PICKS_MIN = [1, 3, 5, 10];
export const END_SIGNAL_MS = 5_000;
export const TOMBSTONE_MS = 10_000;

const MIN_TIMER_MS = 1_000;
const MINUTE_MS = 60_000;
const MAX_TIME = Number.MAX_SAFE_INTEGER;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const isNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;

export function startTimer(durationMs: number, now: number): TimerState {
  const duration = clamp(Number.isFinite(durationMs) ? durationMs : MIN_TIMER_MS, MIN_TIMER_MS, MAX_TIMER_MS);
  return { id: newId(), changedAt: now, durationMs: duration, state: "running", endsAt: now + duration };
}

/** Time left; never negative, 0 when stopped. */
export function remainingMs(t: TimerState, now: number): number {
  if (t.state === "running") return clamp(t.endsAt - now, 0, MAX_TIMER_MS);
  if (t.state === "paused") return clamp(t.remainingMs, 0, MAX_TIMER_MS);
  return 0;
}

export function pauseTimer(t: TimerState, now: number): TimerState {
  if (t.state !== "running") return t;
  return { id: t.id, changedAt: now, durationMs: t.durationMs, state: "paused", remainingMs: remainingMs(t, now) };
}

export function resumeTimer(t: TimerState, now: number): TimerState {
  if (t.state !== "paused") return t;
  return { id: t.id, changedAt: now, durationMs: t.durationMs, state: "running", endsAt: now + t.remainingMs };
}

/** Adds one minute to what is left, capped so the total never exceeds `MAX_TIMER_MS`. */
export function addMinute(t: TimerState, now: number): TimerState {
  if (t.state === "stopped") return t;
  const left = Math.min(MAX_TIMER_MS, remainingMs(t, now) + MINUTE_MS);
  const durationMs = Math.min(MAX_TIMER_MS, Math.max(t.durationMs, left));
  if (t.state === "running") return { id: t.id, changedAt: now, durationMs, state: "running", endsAt: now + left };
  return { id: t.id, changedAt: now, durationMs, state: "paused", remainingMs: left };
}

export function stopTimer(t: TimerState, now: number): TimerState {
  return { id: t.id, changedAt: now, durationMs: t.durationMs, state: "stopped" };
}

/** False for a stopped timer and for one that ran out more than `END_SIGNAL_MS` ago. */
export function isVisible(t: TimerState, now: number): boolean {
  if (t.state === "stopped") return false;
  if (t.state === "running") return now < t.endsAt + END_SIGNAL_MS;
  return true;
}

/** The timer everyone follows: latest `changedAt`, ties to the higher client id. */
export function currentTimer(timers: OwnedTimer[]): OwnedTimer | undefined {
  let best: OwnedTimer | undefined;
  for (const entry of timers) {
    if (
      !best ||
      entry.timer.changedAt > best.timer.changedAt ||
      (entry.timer.changedAt === best.timer.changedAt && entry.clientId > best.clientId)
    )
      best = entry;
  }
  return best;
}

export function shouldDropOwn(own: OwnedTimer, current: OwnedTimer | undefined): boolean {
  return current !== undefined && current.clientId !== own.clientId;
}

/** A well-formed timer rebuilt from untrusted input, or undefined. Never throws. */
export function parseTimer(value: unknown): TimerState | undefined {
  if (!isPlainObject(value)) return undefined;
  const { id, changedAt, durationMs, state } = value;
  if (!isItemId(id) || !isNumber(changedAt, 1, MAX_TIME) || !isNumber(durationMs, 0, MAX_TIMER_MS)) return undefined;
  const base = { id, changedAt, durationMs };
  if (state === "running")
    return isNumber(value.endsAt, changedAt, changedAt + MAX_TIMER_MS) ? { ...base, state, endsAt: value.endsAt } : undefined;
  if (state === "paused")
    return isNumber(value.remainingMs, 0, MAX_TIMER_MS) ? { ...base, state, remainingMs: value.remainingMs } : undefined;
  if (state === "stopped") return { ...base, state };
  return undefined;
}

/** A timer counts only for a participant who is moderating. */
export function parseModeration(state: { moderating?: unknown; timer?: unknown }): ModerationPresence {
  if (!isPlainObject(state) || state.moderating !== true) return { moderating: false };
  const timer = parseTimer(state.timer);
  return timer ? { moderating: true, timer } : { moderating: true };
}

/** The timer of a remote peer, only when the peer is listed as moderating (has a valid name) and its clock is not beyond `latest`. */
export function peerTimer(state: { name?: unknown; moderating?: unknown; timer?: unknown }, latest: number): TimerState | undefined {
  if (!isPlainObject(state) || !peerName(state.name)) return undefined;
  const { moderating, timer } = parseModeration(state);
  return moderating && timer && timer.changedAt <= latest ? timer : undefined;
}

/** Moderation as saved in `sessionStorage`; drops a stopped or run-out timer. Never throws. */
export function restoreModeration(raw: string | null, now: number): ModerationPresence {
  if (raw === null) return { moderating: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { moderating: false };
  }
  const presence = parseModeration(isPlainObject(parsed) ? parsed : {});
  const { timer } = presence;
  if (!timer || timer.state === "stopped" || (timer.state === "running" && now >= timer.endsAt)) return { moderating: presence.moderating };
  return presence;
}
