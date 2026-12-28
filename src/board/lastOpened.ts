import type { BoardInfo } from "./db";
import { read, write } from "../storage";

const OPENED_KEY_PREFIX = "tafel:opened:";

/** Remembers that the board was opened now, beside the boards, so opening a big one does not store it again. */
export const rememberOpened = (id: string): void => write(OPENED_KEY_PREFIX + id, String(Date.now()));

export const forgetOpened = (id: string): void => write(OPENED_KEY_PREFIX + id, undefined);

/** When this browser last opened the board; its last change if that is not known. */
function lastOpened({ id, updatedAt }: BoardInfo): number {
  return Number(read(OPENED_KEY_PREFIX + id)) || updatedAt;
}

/** The boards with the one opened last first, by name where that says nothing. */
export function byLastOpened(boards: Iterable<BoardInfo>): BoardInfo[] {
  return [...boards]
    .map((board) => ({ board, opened: lastOpened(board) }))
    .sort((a, b) => b.opened - a.opened || a.board.name.localeCompare(b.board.name))
    .map(({ board }) => board);
}
