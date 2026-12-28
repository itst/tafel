import { t } from "../i18n";
/** The warning for a board deleted at `deletion`. A board is never deleted while someone has it open, so a date that has passed is not named. */
export function expiryMessage(deletion: number, now: number, format: (time: number) => string): string {
  return deletion > now
    ? t("This board will be deleted from the server on {date} unless someone changes it. Export it to keep a copy.", { date: format(deletion) })
    : t("This board will be deleted from the server once everyone has left it, unless someone changes it. Export it to keep a copy.");
}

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
