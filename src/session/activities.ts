import { t } from "../i18n";

/** What a moderator starts from the Guide menu and everyone follows in the strip. */
export type Activity = "timer" | "writing" | "vote";

/**
 * Why each activity cannot start while the ones in `running` go on; one that can start has no entry. A timer goes
 * with either of the others: beside a vote it counts on its own, during private writing it is the time limit. Private
 * writing would keep votes private too, so those two exclude each other.
 */
export function obstacles(running: Record<Activity, boolean>): Partial<Record<Activity, string>> {
  const found: Partial<Record<Activity, string>> = {};
  if (running.timer) found.timer = running.writing ? t("Private writing already has a time limit") : t("A timer is running");
  if (running.writing) found.writing = found.vote = t("Private writing is running");
  else if (running.vote) found.writing = found.vote = t("A vote is running");
  return found;
}
