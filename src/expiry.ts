const DAY_MS = 86_400_000;
const WARN_BEFORE_MS = 2 * DAY_MS;

/**
 * When the relay will delete a shared board, if that is near: at most two days away, or half the retention where
 * that is shorter. `lastChange` is when the relay last stored a change; without it or the retention nothing is known.
 */
export function expiryWarning(lastChange: number | undefined, retentionDays: number | undefined, now: number): number | undefined {
  if (lastChange === undefined || retentionDays === undefined || !Number.isFinite(lastChange)) return undefined;
  const retention = retentionDays * DAY_MS;
  const deletion = lastChange + retention;
  return now >= deletion - Math.min(WARN_BEFORE_MS, retention / 2) ? deletion : undefined;
}
