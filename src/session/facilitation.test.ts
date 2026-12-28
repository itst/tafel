/** @vitest-environment happy-dom */
import { Awareness } from "y-protocols/awareness";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BoardDoc } from "../board/boardDoc";
import { Facilitation } from "./facilitation";
import { GATHER_TTL_MS } from "./gather";
import { END_SIGNAL_MS, pauseTimer, remainingMs, startTimer } from "./moderation";
import { MAX_WRITING_MS } from "./writing";

const BOARD = "board-1";
const BOX = { x: 0, y: 0, w: 100, h: 100 };

function open(shared = true) {
  const board = new BoardDoc();
  const awareness = new Awareness(board.doc);
  const calls = { hold: 0, moderation: 0, lapsed: 0 };
  const facilitation = new Facilitation(BOARD, board, awareness, {
    shared: () => shared,
    holdChanged: () => void calls.hold++,
    moderationChanged: () => void calls.moderation++,
    writingLapsed: () => void calls.lapsed++,
  });
  const presence = (): Record<string, unknown> => awareness.getLocalState() ?? {};
  return { board, awareness, facilitation, calls, presence };
}

/** Another person on the board, as presence shows them. */
function peer(awareness: Awareness, id: number, state: Record<string, unknown>): void {
  awareness.states.set(id, state);
}

describe("Facilitation", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());

  it("starts as a participant, guided on a shared board only", () => {
    expect(open().facilitation.moderation).toEqual({ moderating: false });
    expect(open().facilitation.guided).toBe(true);
    expect(open(false).facilitation.guided).toBe(false);
  });

  it("publishes moderation, says that it changed and no longer guides the moderator", () => {
    const { facilitation, calls, presence } = open();
    facilitation.setModerating(true);
    expect(presence().moderating).toBe(true);
    expect(calls.moderation).toBe(1);
    expect(facilitation.guided).toBe(false);
  });

  it("gives a timer to moderators only and clears it when moderation ends", () => {
    const { facilitation, presence } = open();
    const timer = startTimer(60_000, Date.now());
    facilitation.setTimer(timer);
    expect(facilitation.timer).toBeUndefined();
    facilitation.setModerating(true);
    facilitation.setTimer(timer);
    expect(facilitation.timer?.timer).toEqual(timer);
    expect(presence().timer).toEqual(timer);
    facilitation.setModerating(false);
    expect(facilitation.timer).toBeUndefined();
    expect(presence().timer).toBeNull();
  });

  it("remembers moderation and the timer across a reload of the page, per board", () => {
    const first = open().facilitation;
    first.setModerating(true);
    first.setTimer(startTimer(60_000, Date.now()));
    const again = open().facilitation;
    expect(again.moderation).toEqual(first.moderation);
    again.forget();
    expect(open().facilitation.moderation).toEqual({ moderating: false });
  });

  it("drops its timer once the end signal has passed", () => {
    const { facilitation } = open();
    facilitation.setModerating(true);
    facilitation.setTimer(startTimer(60_000, Date.now()));
    vi.advanceTimersByTime(60_000 + END_SIGNAL_MS - 1);
    expect(facilitation.moderation.timer).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(facilitation.moderation).toEqual({ moderating: true });
  });

  it("drops its timer at once when another moderator started a newer one", () => {
    const { facilitation, awareness } = open();
    facilitation.setModerating(true);
    facilitation.setTimer(startTimer(60_000, Date.now()));
    vi.advanceTimersByTime(1000);
    const newer = startTimer(120_000, Date.now());
    peer(awareness, 7, { name: "Ada", moderating: true, timer: newer });
    facilitation.watchOwnTimer();
    expect(facilitation.moderation).toEqual({ moderating: true });
    expect(facilitation.timer).toEqual({ clientId: 7, timer: newer });
  });

  it("ignores the timer of a peer who is not moderating", () => {
    const { facilitation, awareness } = open();
    peer(awareness, 7, { name: "Ada", moderating: false, timer: startTimer(60_000, Date.now()) });
    expect(facilitation.timer).toBeUndefined();
  });

  it("asks everyone to gather only while moderating, and takes the request back after a while", () => {
    const { facilitation, presence } = open();
    facilitation.gather(BOX);
    expect(presence().gather).toBeUndefined();
    facilitation.setModerating(true);
    facilitation.gather(BOX);
    expect(presence().gather).toMatchObject({ box: BOX });
    vi.advanceTimersByTime(GATHER_TTL_MS);
    expect(presence().gather).toBeNull();
  });

  it("says when it asks everyone to gather at a frame", () => {
    const { facilitation, presence } = open();
    facilitation.setModerating(true);
    facilitation.gather(BOX, true);
    expect(presence().gather).toMatchObject({ box: BOX, frame: true });
    facilitation.gather(BOX);
    expect(presence().gather).toMatchObject({ box: BOX, frame: false });
  });

  it("takes a gather request back when moderation ends", () => {
    const { facilitation, presence } = open();
    facilitation.setModerating(true);
    facilitation.gather(BOX);
    facilitation.setModerating(false);
    expect(presence().gather).toBeNull();
  });

  it("starts private writing only for a moderator of a shared board outside a voting round", () => {
    const local = open(false).facilitation;
    local.setModerating(true);
    local.startWriting(undefined);
    expect(local.writing).toBeUndefined();
    local.forget();

    const { facilitation } = open();
    facilitation.startWriting(undefined);
    expect(facilitation.writing).toBeUndefined();
    facilitation.setModerating(true);
    facilitation.voting.start({ votesPerPerson: 3, allowStacking: false }, Date.now());
    facilitation.startWriting(undefined);
    expect(facilitation.writing).toBeUndefined();
    facilitation.voting.end(Date.now());
    facilitation.startWriting("frame-1");
    expect(facilitation.writing).toMatchObject({ frame: "frame-1" });
  });

  it("holds a participant's changes during a phase, not a moderator's", () => {
    const { facilitation } = open();
    facilitation.setModerating(true);
    facilitation.startWriting(undefined);
    expect(facilitation.holding).toBe(false);
    facilitation.setModerating(false);
    expect(facilitation.holding).toBe(true);
    facilitation.endWriting();
    expect(facilitation.holding).toBe(true);
    facilitation.setModerating(true);
    facilitation.endWriting();
    expect(facilitation.writing).toBeUndefined();
  });

  it("tells the connection when the hold may have changed, and again when the phase lapses by time", () => {
    const { facilitation, calls } = open();
    facilitation.setModerating(true);
    facilitation.startWriting(undefined);
    facilitation.setModerating(false);
    facilitation.watchWriting();
    const before = calls.hold;
    vi.advanceTimersByTime(MAX_WRITING_MS);
    expect(calls.hold).toBe(before + 1);
    expect(calls.lapsed).toBe(1);
    expect(facilitation.holding).toBe(false);
  });

  it("ends the phase when the moderator's timer runs out", () => {
    const { facilitation } = open();
    facilitation.setModerating(true);
    facilitation.setTimer(startTimer(60_000, Date.now()));
    facilitation.startWriting(undefined);
    facilitation.watchWriting();
    vi.advanceTimersByTime(59_999);
    expect(facilitation.writing).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(facilitation.writing).toBeUndefined();
  });

  it("gives private writing the time limit it is started with", () => {
    const { facilitation } = open();
    facilitation.setModerating(true);
    facilitation.startWriting(undefined, 180_000);
    expect(remainingMs(facilitation.timer!.timer, Date.now())).toBe(180_000);
    facilitation.watchWriting();
    vi.advanceTimersByTime(180_000);
    expect(facilitation.writing).toBeUndefined();
  });

  it("makes a timer that is already there the time limit, paused or not", () => {
    const { facilitation } = open();
    facilitation.setModerating(true);
    const paused = pauseTimer(startTimer(60_000, Date.now()), Date.now());
    facilitation.setTimer(paused);
    facilitation.startWriting(undefined, 180_000);
    expect(facilitation.timer?.timer).toEqual(paused);
  });

  it("starts private writing without a limit while a timer that ran out is still blinking", () => {
    const { facilitation } = open();
    facilitation.setModerating(true);
    facilitation.setTimer(startTimer(60_000, Date.now()));
    vi.advanceTimersByTime(60_000);
    expect(facilitation.timer).toBeDefined();
    facilitation.startWriting(undefined);
    expect(facilitation.timer).toBeUndefined();
    facilitation.watchWriting();
    vi.advanceTimersByTime(END_SIGNAL_MS);
    expect(facilitation.writing).toBeDefined();
  });

  it("does not let a timer that ran out before the phase end it", () => {
    const { facilitation } = open();
    facilitation.setModerating(true);
    facilitation.setTimer(startTimer(60_000, Date.now()));
    vi.advanceTimersByTime(60_001);
    facilitation.settings.startWriting(undefined, Date.now());
    facilitation.watchWriting();
    vi.advanceTimersByTime(1000);
    expect(facilitation.writing).toBeDefined();
  });

  it("ends the countdown together with the phase, but leaves a timer alone without one", () => {
    const { facilitation } = open();
    facilitation.setModerating(true);
    facilitation.startWriting(undefined, 180_000);
    facilitation.endWriting();
    expect(facilitation.writing).toBeUndefined();
    expect(facilitation.timer).toBeUndefined();
    facilitation.setTimer(startTimer(60_000, Date.now()));
    facilitation.endWriting();
    expect(facilitation.timer).toBeDefined();
  });

  it("does nothing after it was destroyed", () => {
    const { facilitation, calls } = open();
    facilitation.setModerating(true);
    facilitation.setTimer(startTimer(60_000, Date.now()));
    facilitation.startWriting(undefined);
    facilitation.watchWriting();
    const before = { ...calls };
    facilitation.destroy();
    vi.advanceTimersByTime(MAX_WRITING_MS);
    expect(calls).toEqual(before);
  });
});
