import { isBoxItem, isLocked, type Item } from "../board/model";
import { MAX_TIMER_MS } from "./moderation";
import { isItemId } from "../board/sanitize";

/** A private writing phase: until it ends, the browsers of guided people keep their board changes to themselves. */
export type WritingPhase = { id: string; startedAt: number; frame?: string };

/** However the phase ends or fails to, nobody's changes are kept back longer than the longest timer runs. */
export const MAX_WRITING_MS = MAX_TIMER_MS;

/** A stored phase; anything malformed counts as none. */
export function parseWriting(value: unknown): WritingPhase | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { id, startedAt, frame } = value as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || typeof startedAt !== "number" || !Number.isFinite(startedAt)) return undefined;
  return { id, startedAt, ...(isItemId(frame) ? { frame } : {}) };
}

/**
 * Whether this browser keeps its changes back now. A start that lies ahead on this clock holds too, so a
 * moderator's slightly fast clock lets no notes through; a start further ahead than the maximum holds nobody, so
 * no browser keeps changes back longer than twice the maximum.
 */
export function isHolding(phase: WritingPhase | undefined, guided: boolean, now: number): boolean {
  return guided && activePhase(phase, now) !== undefined;
}

/** The phase while it can still hold anyone. */
export function activePhase(phase: WritingPhase | undefined, now: number): WritingPhase | undefined {
  return phase && Math.abs(now - phase.startedAt) < MAX_WRITING_MS ? phase : undefined;
}

/**
 * The notes to untangle after a phase: unlocked sticky notes whose middle lies in `frameId`, or all of them on the
 * board without a frame.
 */
export function notesToSpread(items: Item[], frameId: string | undefined): Set<string> {
  const frame = frameId === undefined ? undefined : items.find((item) => item.id === frameId);
  if (frameId !== undefined && (!frame || !isBoxItem(frame))) return new Set();
  const ids = new Set<string>();
  for (const item of items) {
    if (item.kind !== "sticky" || isLocked(item)) continue;
    const x = item.x + item.w / 2;
    const y = item.y + item.h / 2;
    if (!frame || (isBoxItem(frame) && x >= frame.x && x <= frame.x + frame.w && y >= frame.y && y <= frame.y + frame.h)) ids.add(item.id);
  }
  return ids;
}
