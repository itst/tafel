import * as Y from "yjs";
import { fromBase64, toBase64 } from "../base64";
import { read, write } from "../storage";

const LAST_CHANGES_KEY_PREFIX = "tafel:last-changes:";

/**
 * Changes a board had when its page was left, until a save has stored them. A save in IndexedDB reads before it
 * writes, and no browser lets it finish once the page is gone; `localStorage` is written at once. What does not fit
 * there (a few megabytes, e.g. a picture just added) is left to the save.
 */
export function keepLastChanges(id: string, update: Uint8Array): void {
  const kept = lastChanges(id);
  write(LAST_CHANGES_KEY_PREFIX + id, toBase64(kept ? withoutDamage([fromKept(kept), update], update) : update));
}

/** What is kept of the board `id`, as `forgetLastChanges` needs it, if anything is. */
export const lastChanges = (id: string): string | undefined => read(LAST_CHANGES_KEY_PREFIX + id);

/** Hands what is kept to `merge`. Damaged changes are skipped: they must never keep a board from opening or saving. */
export function mergeLastChanges(kept: string, merge: (update: Uint8Array) => void): void {
  const update = fromKept(kept);
  if (!update) return;
  try {
    merge(update);
  } catch (error) {
    console.error("Tafel could not read the last changes to a board", error);
  }
}

/** Forgets the changes of the board `id`; with `stored`, only if no others were kept since those were read. */
export function forgetLastChanges(id: string, stored?: string): void {
  if (stored === undefined || lastChanges(id) === stored) write(LAST_CHANGES_KEY_PREFIX + id, undefined);
}

function fromKept(kept: string): Uint8Array | undefined {
  try {
    return fromBase64(kept);
  } catch {
    return undefined;
  }
}

function withoutDamage(updates: (Uint8Array | undefined)[], fallback: Uint8Array): Uint8Array {
  try {
    return Y.mergeUpdates(updates.filter((update) => update !== undefined));
  } catch {
    return fallback;
  }
}
