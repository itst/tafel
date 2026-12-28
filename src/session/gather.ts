import { newId, type Box } from "../board/model";
import { isItemId, isNumber, isPlainObject } from "../board/sanitize";

/** A moderator's call to look at `box` (board coordinates), sent in presence; `frame` when it is a frame's box, not a view. */
export type Gather = { id: string; at: number; box: Box; frame: boolean };

/** How long a gather stays in the moderator's presence, and how old one may be to still move someone. */
export const GATHER_TTL_MS = 10_000;

const MAX_COORDINATE = 1e9;
const MAX_TIME = Number.MAX_SAFE_INTEGER;

export function newGather(box: Box, now: number, frame = false): Gather {
  return { id: newId(), at: now, box: { x: box.x, y: box.y, w: box.w, h: box.h }, frame };
}

/** A well-formed gather rebuilt from untrusted input, or undefined. Never throws. */
export function parseGather(value: unknown): Gather | undefined {
  if (!isPlainObject(value) || !isItemId(value.id) || !isNumber(value.at, 1, MAX_TIME) || !isPlainObject(value.box)) return undefined;
  const { x, y, w, h } = value.box;
  if (!isNumber(x, -MAX_COORDINATE, MAX_COORDINATE) || !isNumber(y, -MAX_COORDINATE, MAX_COORDINATE)) return undefined;
  if (!isNumber(w, 0, MAX_COORDINATE) || !isNumber(h, 0, MAX_COORDINATE) || w === 0 || h === 0) return undefined;
  return { id: value.id, at: value.at, box: { x, y, w, h }, frame: value.frame === true };
}

/**
 * The gather to move this person's view to: the newest one from a moderating peer that is not in `seen`, not older
 * than `GATHER_TTL_MS` and not more than `maxSkewMs` ahead of `now`.
 */
export function gatherToFollow(
  peers: readonly { moderating: boolean; gather?: Gather }[],
  seen: ReadonlySet<string>,
  now: number,
  maxSkewMs: number,
): Gather | undefined {
  let best: Gather | undefined;
  for (const { moderating, gather } of peers) {
    if (!moderating || !gather || seen.has(gather.id)) continue;
    if (gather.at + GATHER_TTL_MS < now || gather.at > now + maxSkewMs) continue;
    if (!best || gather.at > best.at) best = gather;
  }
  return best;
}
