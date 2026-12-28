import type { Awareness } from "y-protocols/awareness";
import type { BoardDoc } from "../board/boardDoc";
import { GATHER_TTL_MS, newGather } from "./gather";
import type { Box } from "../board/model";
import {
  END_SIGNAL_MS,
  TOMBSTONE_MS,
  currentTimer,
  isVisible,
  remainingMs,
  peerTimer,
  restoreModeration,
  shouldDropOwn,
  startTimer,
  stopTimer,
  type ModerationPresence,
  type OwnedTimer,
  type TimerState,
} from "./moderation";
import { isGuided } from "./session";
import { SessionDoc } from "./sessionDoc";
import { read, write } from "../storage";
import { Voting } from "./votingDoc";
import { MAX_WRITING_MS, activePhase, isHolding, type WritingPhase } from "./writing";

const MODERATION_KEY_PREFIX = "tafel:moderation:";
export const MAX_CLOCK_SKEW_MS = 60_000;

type PeerState = { name?: unknown; moderating?: unknown; timer?: unknown };

export type FacilitationHost = {
  /** Whether the board is shared now; a board can become shared while it is open. */
  shared(): boolean;
  /** Called when what this browser keeps back during private writing may have changed. */
  holdChanged(): void;
  /** Called after this person's moderation or timer changed. */
  moderationChanged(): void;
  /** Called when a writing phase lapsed by time, which no document change announces. */
  writingLapsed(): void;
};

/**
 * Running a session on one open board: this person's moderation and timer (kept in presence and, for reloads, in
 * `sessionStorage`), "bring everyone here", the private writing phase, voting and the session settings.
 * It publishes into `awareness` but never sets the whole local state: the name, color and cursor are the owner's.
 */
export class Facilitation {
  readonly voting: Voting;
  /** What moderators have set for the board; it only binds people who are `guided`. */
  readonly settings: SessionDoc;
  private own: ModerationPresence;
  private ownTimerExpiry?: ReturnType<typeof setTimeout>;
  private gatherExpiry?: ReturnType<typeof setTimeout>;
  /** Fires when a writing phase can hold nobody any longer. */
  private writingRelease?: ReturnType<typeof setTimeout>;
  /** Fires when this moderator's timer runs out during a writing phase. */
  private writingEnd?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly boardId: string,
    private readonly board: BoardDoc,
    private readonly awareness: Awareness,
    private readonly host: FacilitationHost,
  ) {
    this.own = this.stored();
    this.voting = new Voting(board);
    this.settings = new SessionDoc(board);
  }

  /** This participant's own moderation state. */
  get moderation(): ModerationPresence {
    return this.own;
  }

  /** On a shared board without moderating: session settings apply to this person. */
  get guided(): boolean {
    return isGuided(this.host.shared(), this.own.moderating);
  }

  /** The timer everyone follows, from moderating participants only; undefined when none is visible. */
  get timer(): OwnedTimer | undefined {
    const current = this.current();
    return current && isVisible(current.timer, Date.now()) ? current : undefined;
  }

  /** The private writing phase, while it can still hold anyone's changes. */
  get writing(): WritingPhase | undefined {
    return activePhase(this.settings.settings.writing, Date.now());
  }

  /** Whether this browser keeps its board changes to itself right now. */
  get holding(): boolean {
    return isHolding(this.settings.settings.writing, this.guided, Date.now());
  }

  /** Turning moderation off clears the own timer. */
  setModerating(on: boolean): void {
    this.update(on ? { moderating: true, timer: this.own.timer } : { moderating: false });
  }

  /** Only a moderating participant has a timer. */
  setTimer(timer: TimerState | undefined): void {
    if (!this.own.moderating) return;
    this.update(timer ? { moderating: true, timer } : { moderating: true });
  }

  /**
   * Starts a private writing phase: until it ends, the browsers of guided people keep their board changes to
   * themselves. Only while moderating a shared board, and not during a voting round, whose ballots would be kept too.
   * A timer with time left becomes the time limit; without one it is `limitMs`, or none.
   */
  startWriting(frame: string | undefined, limitMs?: number): void {
    if (!this.host.shared() || !this.own.moderating || this.voting.round) return;
    const now = Date.now();
    const timer = this.timer?.timer;
    if (!timer || remainingMs(timer, now) === 0) {
      if (limitMs !== undefined) this.setTimer(startTimer(limitMs, now));
      else if (timer) this.setTimer(stopTimer(timer, now));
    }
    this.settings.startWriting(frame, now);
  }

  /** Ends the phase and its time limit, so everyone's kept changes go out; only while moderating. */
  endWriting(): void {
    if (!this.own.moderating || !this.writing) return;
    const timer = this.timer?.timer;
    this.settings.endWriting();
    if (timer) this.setTimer(stopTimer(timer, Date.now()));
  }

  /** Asks everyone else on the board to look at `box` (board coordinates), a frame's if `frame`; only while moderating. */
  gather(box: Box, frame = false): void {
    if (!this.own.moderating) return;
    clearTimeout(this.gatherExpiry);
    this.awareness.setLocalStateField("gather", newGather(box, Date.now(), frame));
    this.gatherExpiry = setTimeout(() => this.awareness.setLocalStateField("gather", null), GATHER_TTL_MS);
  }

  /** Reads this person's moderation again from what the page stored, for a page restored from the back/forward cache. */
  restore(): void {
    this.own = this.stored();
  }

  /** Forgets the stored moderation, so reopening the board later does not start as a moderator. */
  forget(): void {
    write(MODERATION_KEY_PREFIX + this.boardId, undefined, "session");
  }

  /** Drops the own timer at once when another one took over, else lets it expire after its tombstone or end signal. */
  watchOwnTimer(): void {
    clearTimeout(this.ownTimerExpiry);
    this.ownTimerExpiry = undefined;
    const own = this.own.timer;
    if (!own) return;
    const current = this.current();
    if (current && shouldDropOwn({ clientId: this.board.doc.clientID, timer: own }, current)) {
      return this.update({ moderating: this.own.moderating });
    }
    let expiresAt: number;
    if (own.state === "stopped") expiresAt = own.changedAt + TOMBSTONE_MS;
    else if (own.state === "running") expiresAt = own.endsAt + END_SIGNAL_MS;
    else return;
    this.ownTimerExpiry = setTimeout(
      () => {
        if (this.own.timer?.id === own.id) this.update({ moderating: this.own.moderating });
      },
      Math.max(0, expiresAt - Date.now()),
    );
  }

  /**
   * Keeps the connection's hold in step with the writing phase and with whether this person is guided, lets the
   * phase lapse after `MAX_WRITING_MS`, and ends it when this moderator's running timer reaches zero. A timer that
   * ran out before the phase began is still announced for a moment and says nothing about it.
   */
  watchWriting(): void {
    this.host.holdChanged();
    clearTimeout(this.writingRelease);
    clearTimeout(this.writingEnd);
    this.writingRelease = this.writingEnd = undefined;
    const phase = this.settings.settings.writing;
    const now = Date.now();
    if (!phase || !activePhase(phase, now)) return;
    this.writingRelease = setTimeout(() => {
      this.host.holdChanged();
      this.host.writingLapsed();
    }, phase.startedAt + MAX_WRITING_MS - now);
    const timer = this.own.timer;
    if (!this.own.moderating || timer?.state !== "running" || timer.endsAt <= phase.startedAt) return;
    this.writingEnd = setTimeout(() => {
      if (this.own.moderating && this.own.timer?.id === timer.id && this.settings.settings.writing?.id === phase.id) this.settings.endWriting();
    }, Math.max(0, timer.endsAt - now));
  }

  destroy(): void {
    clearTimeout(this.ownTimerExpiry);
    clearTimeout(this.gatherExpiry);
    clearTimeout(this.writingRelease);
    clearTimeout(this.writingEnd);
    this.voting.destroy();
    this.settings.destroy();
  }

  private stored(): ModerationPresence {
    return restoreModeration(read(MODERATION_KEY_PREFIX + this.boardId, "session") ?? null, Date.now());
  }

  /** Applies and stores own moderation; if storage is unavailable, it is just not restored after a reload. */
  private update(moderation: ModerationPresence): void {
    this.own = moderation;
    write(MODERATION_KEY_PREFIX + this.boardId, JSON.stringify(moderation), "session");
    this.awareness.setLocalStateField("moderating", moderation.moderating);
    this.awareness.setLocalStateField("timer", moderation.timer ?? null);
    if (!moderation.moderating) this.awareness.setLocalStateField("gather", null);
    this.watchOwnTimer();
    this.host.moderationChanged();
  }

  /** Timers of this browser and of moderating peers, ignoring peers whose clocks run far ahead. */
  private current(): OwnedTimer | undefined {
    const timers: OwnedTimer[] = [];
    const own = this.board.doc.clientID;
    const latest = Date.now() + MAX_CLOCK_SKEW_MS;
    if (this.own.moderating && this.own.timer) timers.push({ clientId: own, timer: this.own.timer });
    for (const [id, state] of this.awareness.getStates() as Map<number, PeerState>) {
      if (id === own) continue;
      const timer = peerTimer(state, latest);
      if (timer) timers.push({ clientId: id, timer });
    }
    return currentTimer(timers);
  }
}
