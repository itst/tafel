import { newId } from "../board/model";
import { keysWith, read, removeAll, write } from "../storage";

const VOTER_KEY_PREFIX = "tafel:voter:";

/** The round a stored id belongs to. */
const roundOf = (key: string): string => key.slice(key.indexOf(":", VOTER_KEY_PREFIX.length) + 1);

/**
 * The random ids this browser votes under: one per round, stored so a reload keeps the ballot, and remembered on this
 * page too, so a browser that cannot store them still votes under one id per round. They are filed by board, to be
 * forgotten with its next round, but a round keeps its id on every board: sharing a board again copies it with the
 * round under way and its ballots, and another id would give everyone their votes a second time.
 */
export class VoterIds {
  private readonly handedOut = new Map<string, string>();

  /** The id for `round` on `boardId`; ids of that board's other rounds are forgotten. */
  of(boardId: string, round: string): string {
    const prefix = VOTER_KEY_PREFIX + boardId + ":";
    const key = prefix + round;
    const existing = this.handedOut.get(key) ?? read(key);
    if (existing) return existing;
    const id = this.ofRound(round) ?? newId();
    removeAll(prefix);
    write(key, id);
    this.handedOut.set(key, id);
    return id;
  }

  /** The id this browser has for `round` on any board. */
  private ofRound(round: string): string | undefined {
    const key = [...this.handedOut.keys(), ...keysWith(VOTER_KEY_PREFIX)].find((filed) => roundOf(filed) === round);
    return key === undefined ? undefined : (this.handedOut.get(key) ?? read(key));
  }
}
