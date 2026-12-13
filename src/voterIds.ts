import { newId } from "./model";
import { read, removeAll, write } from "./storage";

const VOTER_KEY_PREFIX = "tafel:voter:";

/**
 * The random ids this browser votes under: one per board and round, stored so a reload keeps the ballot, and
 * remembered on this page too, so a browser that cannot store them still votes under one id per round.
 */
export class VoterIds {
  private readonly handedOut = new Map<string, string>();

  /** The id for `round` on `boardId`; ids of that board's other rounds are forgotten. */
  of(boardId: string, round: string): string {
    const prefix = VOTER_KEY_PREFIX + boardId + ":";
    const key = prefix + round;
    const existing = this.handedOut.get(key) ?? read(key);
    if (existing) return existing;
    removeAll(prefix);
    const id = newId();
    write(key, id);
    this.handedOut.set(key, id);
    return id;
  }
}
