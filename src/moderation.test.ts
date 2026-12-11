import { describe, expect, it } from "vitest";
import {
  END_SIGNAL_MS,
  MAX_TIMER_MS,
  addMinute,
  currentTimer,
  isVisible,
  parseModeration,
  parseTimer,
  peerTimer,
  pauseTimer,
  remainingMs,
  restoreModeration,
  resumeTimer,
  shouldDropOwn,
  startTimer,
  stopTimer,
  type TimerState,
} from "./moderation";

const MIN = 60_000;

describe("timer transitions", () => {
  it("counts down, pauses and resumes", () => {
    const t = startTimer(3 * MIN, 0);
    expect(remainingMs(t, MIN)).toBe(2 * MIN);
    const paused = pauseTimer(t, MIN);
    expect(remainingMs(paused, 5 * MIN)).toBe(2 * MIN);
    const resumed = resumeTimer(paused, 90_000);
    expect(remainingMs(resumed, 100_000)).toBe(110_000);
    expect(resumed.id).toBe(t.id);
    expect(resumed.changedAt).toBe(90_000);
  });

  it("adds a minute while running and paused", () => {
    const t = startTimer(3 * MIN, 0);
    expect(remainingMs(addMinute(t, MIN), MIN)).toBe(3 * MIN);
    const paused = pauseTimer(t, MIN);
    expect(remainingMs(addMinute(paused, 2 * MIN), 2 * MIN)).toBe(3 * MIN);
  });

  it("caps the total at the maximum", () => {
    const t = startTimer(MAX_TIMER_MS, 0);
    expect(remainingMs(addMinute(t, 0), 0)).toBe(MAX_TIMER_MS);
  });

  it("bounds remaining time for a hand-built state", () => {
    const wild: TimerState = { id: "a", changedAt: 1, durationMs: 1, state: "running", endsAt: 9e15 };
    expect(remainingMs(wild, 0)).toBe(MAX_TIMER_MS);
    expect(remainingMs({ id: "a", changedAt: 1, durationMs: 1, state: "paused", remainingMs: 9e15 }, 0)).toBe(MAX_TIMER_MS);
  });

  it("clamps the duration", () => {
    expect(startTimer(0, 0).durationMs).toBe(1000);
    expect(startTimer(200 * MIN, 0).durationMs).toBe(99 * MIN);
  });

  it("never reports negative remaining time and stopped is zero", () => {
    const t = startTimer(MIN, 0);
    expect(remainingMs(t, 10 * MIN)).toBe(0);
    expect(remainingMs(stopTimer(t, 1), 2)).toBe(0);
    expect(stopTimer(t, 5)).toMatchObject({ state: "stopped", id: t.id, changedAt: 5 });
  });
});

describe("isVisible", () => {
  const t = startTimer(MIN, 0);
  it("shows until the end signal is over", () => {
    expect(isVisible(t, 30_000)).toBe(true);
    expect(isVisible(t, MIN + END_SIGNAL_MS - 1000)).toBe(true);
    expect(isVisible(t, MIN + END_SIGNAL_MS + 1000)).toBe(false);
    expect(isVisible(stopTimer(t, 1), 2)).toBe(false);
  });
});

describe("currentTimer", () => {
  const a = startTimer(MIN, 1);
  const b = { ...a, changedAt: 2 };
  it("prefers the later change, then the higher client id", () => {
    expect(currentTimer([{ clientId: 9, timer: a }, { clientId: 1, timer: b }])?.clientId).toBe(1);
    expect(currentTimer([{ clientId: 1, timer: b }, { clientId: 5, timer: { ...b } }])?.clientId).toBe(5);
    expect(currentTimer([])).toBeUndefined();
  });

  it("lets a takeover drop the previous owner's timer", () => {
    const A = { clientId: 1, timer: a };
    const B = { clientId: 2, timer: pauseTimer(a, 2) };
    const current = currentTimer([A, B]);
    expect(shouldDropOwn(A, current)).toBe(true);
    expect(shouldDropOwn(B, current)).toBe(false);
  });

  it("has no timer when the owner leaves", () => {
    const entries = [{ clientId: 1, timer: a }];
    expect(currentTimer(entries.filter((entry) => entry.clientId !== 1))).toBeUndefined();
  });

  it("does not drop when nothing is current", () => {
    expect(shouldDropOwn({ clientId: 1, timer: a }, undefined)).toBe(false);
  });
});

describe("parsing", () => {
  const running = startTimer(MIN, 1000);

  it("accepts a valid timer from a moderator", () => {
    expect(parseModeration({ moderating: true, timer: running })).toEqual({ moderating: true, timer: running });
    expect(parseTimer(stopTimer(running, 2000))).toEqual(stopTimer(running, 2000));
    expect(parseTimer(pauseTimer(running, 2000))).toEqual(pauseTimer(running, 2000));
  });

  it("drops what is invalid", () => {
    expect(parseModeration({ moderating: "yes" })).toEqual({ moderating: false });
    expect(parseModeration({ moderating: false, timer: running })).toEqual({ moderating: false });
    expect(parseModeration({ moderating: true, timer: { ...running, endsAt: "5" } })).toEqual({ moderating: true });
    expect(parseTimer({ ...running, endsAt: Infinity })).toBeUndefined();
    expect(parseTimer({ ...running, durationMs: MAX_TIMER_MS + 1 })).toBeUndefined();
    expect(parseTimer({ ...running, changedAt: 0 })).toBeUndefined();
    expect(parseTimer({ ...running, id: "" })).toBeUndefined();
    expect(parseTimer({ ...running, state: "other" })).toBeUndefined();
    expect(parseTimer({ id: "a", changedAt: 1, durationMs: 1, state: "paused", remainingMs: -1 })).toBeUndefined();
    expect(parseTimer({ ...running, endsAt: 9e15 })).toBeUndefined();
    expect(parseTimer({ ...running, endsAt: running.changedAt + MAX_TIMER_MS + 1 })).toBeUndefined();
    expect(parseTimer({ ...running, endsAt: running.changedAt - 1 })).toBeUndefined();
    expect(parseTimer({ ...running, endsAt: running.changedAt + MAX_TIMER_MS })).toBeDefined();
    expect(parseTimer(null)).toBeUndefined();
    expect(parseTimer([])).toBeUndefined();
    expect(parseTimer("x")).toBeUndefined();
  });

  it("does not throw on odd input", () => {
    expect(parseModeration(null as never)).toEqual({ moderating: false });
    expect(parseModeration({ moderating: true, timer: Object.create({ id: "x" }) })).toEqual({ moderating: true });
  });
});

describe("restoreModeration", () => {
  const running = startTimer(MIN, 1000);
  const raw = JSON.stringify({ moderating: true, timer: running });

  it("keeps a running timer with the same end", () => {
    expect(restoreModeration(raw, 2000)).toEqual({ moderating: true, timer: running });
  });

  it("drops an expired or stopped timer but keeps moderating", () => {
    expect(restoreModeration(raw, 1000 + MIN + 1)).toEqual({ moderating: true });
    expect(restoreModeration(JSON.stringify({ moderating: true, timer: stopTimer(running, 2000) }), 3000)).toEqual({ moderating: true });
  });

  it("falls back on garbage", () => {
    expect(restoreModeration(null, 0)).toEqual({ moderating: false });
    expect(restoreModeration("{nope", 0)).toEqual({ moderating: false });
    expect(restoreModeration("5", 0)).toEqual({ moderating: false });
  });

  it("keeps a paused timer", () => {
    const paused: TimerState = pauseTimer(running, 2000);
    expect(restoreModeration(JSON.stringify({ moderating: true, timer: paused }), 9e9).timer).toEqual(paused);
  });
});

describe("peerTimer", () => {
  const timer = startTimer(1000, MIN);
  it("counts only a named, moderating peer", () => {
    expect(peerTimer({ name: "Ben", moderating: true, timer }, 5000)).toEqual(timer);
    expect(peerTimer({ moderating: true, timer }, 5000)).toBeUndefined();
    expect(peerTimer({ name: "  ", moderating: true, timer }, 5000)).toBeUndefined();
    expect(peerTimer({ name: "Ben", moderating: false, timer }, 5000)).toBeUndefined();
  });

  it("ignores a clock beyond the limit", () => {
    expect(peerTimer({ name: "Ben", moderating: true, timer }, 999)).toBeUndefined();
  });
});
