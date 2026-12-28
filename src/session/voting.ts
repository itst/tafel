import { containsBox, frameBox, isLocked, type Item } from "../board/model";
import { isItemId, isPlainObject } from "../board/sanitize";

export type VoteSettings = { votesPerPerson: number; allowStacking: boolean; scope?: string };
export type Round = VoteSettings & { id: string; startedAt: number };
export type Ballot = { round: string; votes: Record<string, number> };
export type VoteResult = { round: string; endedAt: number; scope?: string; totals: Record<string, number> };

export const MAX_VOTES_PER_PERSON = 20;
export const MAX_RESULTS = 50;
const MAX_ENTRIES = 5000;
const MAX_TOTAL = 1_000_000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const countOf = (counts: Record<string, number>, id: string): number => (Object.hasOwn(counts, id) ? counts[id] : 0);

/** Sets an own property, also for ids such as "__proto__" that plain assignment would treat as the prototype. */
const setCount = (counts: Record<string, number>, id: string, count: number): void => {
  Object.defineProperty(counts, id, { value: count, enumerable: true, writable: true, configurable: true });
};

export function normalizeSettings(settings: VoteSettings): VoteSettings {
  const votesPerPerson = Math.min(MAX_VOTES_PER_PERSON, Math.max(1, Math.floor(settings.votesPerPerson) || 1));
  return { ...settings, votesPerPerson, allowStacking: votesPerPerson > 1 && settings.allowStacking };
}

export const isVotable = (item: Item): boolean => item.kind === "sticky" || item.kind === "shape" || item.kind === "image" || item.kind === "icon";

/**
 * Votable items; with a scope only those inside that frame (none if the frame is gone). Locked items are left out:
 * what a template or a moderator fixed in place is part of the board, not an idea. Locking an item during a round
 * takes its votes out of the count.
 */
export function votableIds(items: Item[], scope?: string): Set<string> {
  let area;
  if (scope !== undefined) {
    const frame = items.find((item) => item.id === scope);
    if (frame?.kind !== "frame") return new Set();
    area = frameBox(frame);
  }
  const ids = new Set<string>();
  for (const item of items) {
    if (!isVotable(item) || isLocked(item)) continue;
    if (area && !containsBox(area, item as Exclude<Item, { kind: "connector" }>)) continue;
    ids.add(item.id);
  }
  return ids;
}

export function votesUsed(ballot: Ballot | undefined, votable: ReadonlySet<string>): number {
  let used = 0;
  if (ballot) for (const [id, count] of Object.entries(ballot.votes)) if (votable.has(id)) used += count;
  return used;
}

/** The ballot with one more vote on the item, or undefined when that is not allowed. */
export function addVote(ballot: Ballot | undefined, round: Round, itemId: string, votable: ReadonlySet<string>): Ballot | undefined {
  const current = ballot?.round === round.id ? ballot : undefined;
  if (!votable.has(itemId)) return undefined;
  if (votesUsed(current, votable) >= round.votesPerPerson) return undefined;
  const have = current ? countOf(current.votes, itemId) : 0;
  if (have > 0 && !round.allowStacking) return undefined;
  const votes = { ...current?.votes };
  setCount(votes, itemId, have + 1);
  return { round: round.id, votes };
}

/** The ballot with one vote less on the item, or undefined when there was none. */
export function removeVote(ballot: Ballot | undefined, itemId: string): Ballot | undefined {
  const have = ballot ? countOf(ballot.votes, itemId) : 0;
  if (!ballot || have <= 0) return undefined;
  const votes = { ...ballot.votes };
  if (have === 1) delete votes[itemId];
  else setCount(votes, itemId, have - 1);
  return { round: ballot.round, votes };
}

/** Sums the round's ballots; each is capped to the round's rules, dropping excess in item-id order. */
export function tally(ballots: Ballot[], round: Round, votable: ReadonlySet<string>): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const ballot of ballots) {
    if (ballot.round !== round.id) continue;
    let left = round.votesPerPerson;
    for (const id of Object.keys(ballot.votes).sort()) {
      if (left <= 0) break;
      if (!votable.has(id)) continue;
      const count = Math.min(round.allowStacking ? countOf(ballot.votes, id) : 1, left);
      if (!(count > 0)) continue;
      left -= count;
      setCount(totals, id, countOf(totals, id) + count);
    }
  }
  return totals;
}

/** Items of the result that still exist, most votes first, ties in board order. */
export function ranked(result: VoteResult, items: Item[]): { id: string; votes: number }[] {
  const rows: { id: string; votes: number }[] = [];
  for (const item of items) {
    const votes = countOf(result.totals, item.id);
    if (votes > 0) rows.push({ id: item.id, votes });
  }
  return rows.sort((a, b) => b.votes - a.votes);
}

const isId = (value: unknown): value is string => typeof value === "string" && UUID_V4.test(value);
const isCount = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 && value <= max;

function parseCounts(value: unknown, max: number): Record<string, number> | undefined {
  if (!isPlainObject(value)) return undefined;
  const entries = Object.entries(value);
  if (entries.length > MAX_ENTRIES) return undefined;
  const counts: Record<string, number> = {};
  for (const [id, count] of entries) {
    if (!isItemId(id) || !isCount(count, max)) return undefined;
    setCount(counts, id, count);
  }
  return counts;
}

export function parseRound(value: unknown): Round | undefined {
  if (!isPlainObject(value)) return undefined;
  const { id, startedAt, votesPerPerson, allowStacking, scope } = value;
  if (!isId(id) || typeof startedAt !== "number" || !Number.isFinite(startedAt)) return undefined;
  if (!isCount(votesPerPerson, MAX_VOTES_PER_PERSON) || typeof allowStacking !== "boolean") return undefined;
  if (scope !== undefined && !isItemId(scope)) return undefined;
  const settings = normalizeSettings({ votesPerPerson, allowStacking });
  return { id, startedAt, ...settings, ...(scope !== undefined ? { scope } : {}) };
}

export function parseBallot(value: unknown): Ballot | undefined {
  if (!isPlainObject(value) || !isId(value.round)) return undefined;
  const votes = parseCounts(value.votes, MAX_VOTES_PER_PERSON);
  return votes && { round: value.round, votes };
}

export function parseResult(value: unknown): VoteResult | undefined {
  if (!isPlainObject(value) || !isId(value.round)) return undefined;
  const { endedAt, scope } = value;
  if (typeof endedAt !== "number" || !Number.isFinite(endedAt)) return undefined;
  if (scope !== undefined && !isItemId(scope)) return undefined;
  const totals = parseCounts(value.totals, MAX_TOTAL);
  return totals && { round: value.round, endedAt, ...(scope !== undefined ? { scope } : {}), totals };
}
