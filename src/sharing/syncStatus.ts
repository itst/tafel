import type { SyncStatus } from "./sync";
import { t } from "../i18n";

/** How long a shared board may be out of touch with the server before the interface says so in words. */
export const AWAY_NOTICE_MS = 10_000;

/** What to tell the person about a shared board that is not live; `shareAgain` offers a new link as the way out. */
export type StatusNotice = { text: string; shareAgain: boolean };


const NOTICES: Partial<Record<SyncStatus, StatusNotice>> = {
  missing: {
    text: t("This board is no longer on the server, and its link no longer works. Your changes stay in this browser only. Export the board to keep a copy, or share it again."),
    shareAgain: true,
  },
  denied: {
    text: t("The server no longer accepts this board's password. Your changes stay in this browser only. Export the board to keep a copy, or share it again."),
    shareAgain: true,
  },
  limited: {
    text: t("The server makes your network wait after too many wrong passwords. Your changes are kept in this browser and sent once it lets you back in."),
    shareAgain: false,
  },
  full: {
    text: t("The server has no room for more changes right now. Your changes are kept in this browser and sent once it has. Export the board to be safe."),
    shareAgain: false,
  },
};

const AWAY: StatusNotice = {
  text: t("No connection to the server. Your changes are kept in this browser and sent when the connection returns."),
  shareAgain: false,
};

/** The notice for a board in `status` that has not been live for `awayMs`; nothing while all is well or the wait is short. */
export function statusNotice(status: SyncStatus | undefined, awayMs: number): StatusNotice | undefined {
  if (status === undefined || status === "online") return undefined;
  return NOTICES[status] ?? (awayMs >= AWAY_NOTICE_MS ? AWAY : undefined);
}

/** Whether the board's link is dead for good, so the only way to share it is under a new one. */
export const sharedAgainOnly = (status: SyncStatus | undefined): boolean => status === "missing" || status === "denied";

/** Since when which board has not been live. */
export type Away = { board: string; at: number };

/** Follows a board through its statuses: the time it stopped being live is kept across retries, and dropped once it is live. */
export function awaySince(before: Away | undefined, board: string, status: SyncStatus | undefined, now: number): Away | undefined {
  if (status === undefined || status === "online") return undefined;
  return before?.board === board ? before : { board, at: now };
}
