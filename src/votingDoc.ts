import type * as Y from "yjs";
import { LOCAL_ORIGIN, type BoardDoc } from "./boardDoc";
import { newId } from "./model";
import {
  MAX_RESULTS,
  addVote,
  normalizeSettings,
  parseBallot,
  parseResult,
  parseRound,
  removeVote,
  tally,
  votableIds,
  votesUsed,
  type Ballot,
  type Round,
  type VoteResult,
  type VoteSettings,
} from "./voting";

const ballotKey = (round: string, voter: string): string => `${round}:${voter}`;

/**
 * Voting rounds, ballots and results stored in the board document. Everything read back is untrusted and parsed;
 * what fails to parse is ignored. These maps are not tracked by the undo manager.
 */
export class Voting {
  private readonly state: Y.Map<unknown>;
  private readonly ballots: Y.Map<unknown>;
  private readonly resultMap: Y.Map<unknown>;
  private readonly listeners = new Set<() => void>();
  private readonly onTransaction = (transaction: Y.Transaction): void => {
    const changed = transaction.changed as Map<unknown, unknown>;
    if (changed.has(this.state) || changed.has(this.ballots) || changed.has(this.resultMap)) for (const listener of [...this.listeners]) listener();
  };

  constructor(private readonly board: BoardDoc) {
    this.state = board.doc.getMap("voting");
    this.ballots = board.doc.getMap("ballots");
    this.resultMap = board.doc.getMap("results");
    board.doc.on("afterTransaction", this.onTransaction);
  }

  get round(): Round | undefined {
    return parseRound(this.state.get("round"));
  }

  start(settings: VoteSettings, now: number): Round {
    const round: Round = { id: newId(), startedAt: now, ...normalizeSettings(settings) };
    this.board.doc.transact(() => {
      this.clearBallots();
      this.state.set("round", round);
    }, LOCAL_ORIGIN);
    return round;
  }

  ballot(voterId: string): Ballot | undefined {
    const round = this.round;
    if (!round) return undefined;
    const ballot = parseBallot(this.ballots.get(ballotKey(round.id, voterId)));
    return ballot?.round === round.id ? ballot : undefined;
  }

  cast(voterId: string, itemId: string): boolean {
    const round = this.round;
    if (!round) return false;
    const next = addVote(this.ballot(voterId), round, itemId, votableIds(this.board.items, round.scope));
    if (!next) return false;
    this.board.doc.transact(() => this.ballots.set(ballotKey(round.id, voterId), next), LOCAL_ORIGIN);
    return true;
  }

  retract(voterId: string, itemId: string): boolean {
    const round = this.round;
    if (!round) return false;
    const next = removeVote(this.ballot(voterId), itemId);
    if (!next) return false;
    this.board.doc.transact(() => this.ballots.set(ballotKey(round.id, voterId), next), LOCAL_ORIGIN);
    return true;
  }

  progress(): { done: number; voters: number } {
    const round = this.round;
    if (!round) return { done: 0, voters: 0 };
    const votable = votableIds(this.board.items, round.scope);
    let done = 0;
    let voters = 0;
    for (const ballot of this.roundBallots(round)) {
      voters++;
      if (votesUsed(ballot, votable) === round.votesPerPerson) done++;
    }
    return { done, voters };
  }

  end(now: number): VoteResult | undefined {
    const round = this.round;
    if (!round) return undefined;
    const totals = tally(this.roundBallots(round), round, votableIds(this.board.items, round.scope));
    const result: VoteResult = { round: round.id, endedAt: now, ...(round.scope !== undefined ? { scope: round.scope } : {}), totals };
    this.board.doc.transact(() => {
      this.resultMap.set(round.id, result);
      this.clearBallots();
      this.state.delete("round");
      this.prune();
    }, LOCAL_ORIGIN);
    return result;
  }

  get results(): VoteResult[] {
    return this.parsedResults().map(({ result }) => result);
  }

  deleteResult(round: string): void {
    if (!this.resultMap.has(round)) return;
    this.board.doc.transact(() => this.resultMap.delete(round), LOCAL_ORIGIN);
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  destroy(): void {
    this.board.doc.off("afterTransaction", this.onTransaction);
    this.listeners.clear();
  }

  private roundBallots(round: Round): Ballot[] {
    const found: Ballot[] = [];
    for (const [key, value] of this.ballots) {
      if (!key.startsWith(ballotKey(round.id, ""))) continue;
      const ballot = parseBallot(value);
      if (ballot?.round === round.id) found.push(ballot);
    }
    return found;
  }

  /** Deletes every ballot, including orphans of ended rounds that reappeared after a merge. */
  private clearBallots(): void {
    for (const key of [...this.ballots.keys()]) this.ballots.delete(key);
  }

  private parsedResults(): { key: string; result: VoteResult }[] {
    const found: { key: string; result: VoteResult }[] = [];
    for (const [key, value] of this.resultMap) {
      const result = parseResult(value);
      if (result && result.round === key) found.push({ key, result });
    }
    return found.sort((a, b) => a.result.endedAt - b.result.endedAt);
  }

  private prune(): void {
    const all = this.parsedResults();
    for (const { key } of all.slice(0, Math.max(0, all.length - MAX_RESULTS))) this.resultMap.delete(key);
  }
}
