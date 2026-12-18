# What keeps the relay from filling up

Status: built 2026-12-13. The rules themselves are in `AGENTS.md` ("Sharing protocol"); this note says why they are as they are and what is still open.

## The problem

The relay stores what clients send and cannot read it, so it cannot judge it. Three things had no bound:

- how many boards exist, on a server without a create token,
- how large one board's log grows, since it only shrinks when a client compacts it,
- how much memory a board takes, since a board in use is held in memory whole.

## What was built

| Guard | Setting | What happens at the limit |
| --- | --- | --- |
| Free disk space | `MIN_FREE_BYTES`, 1 GB | No update is stored and no board created; boards can still be opened and compacted |
| Log size per board | `MAX_ROOM_BYTES`, 4 × the largest message (400 MB) | Updates to that board are refused until someone compacts it |
| New boards per address and hour | `MAX_NEW_BOARDS_PER_HOUR`, 30 | Creating is refused; only counted while no create token is required |
| What the boards one address has open hold together | `MAX_ADDRESS_BYTES`, 2 GB | That address opens no further board and its updates are refused; measured before a board is loaded, by the size of its log |

In each case the relay answers `full`. The client keeps the change, compacts at once if it is the board's compactor, tells the person in words and logs in again every 30 seconds.

## Why this way

- **A message of its own, not `denied`.** Clients treat `denied` as final and would show "Access denied" and stop. `full` is temporary and must not cost anyone their changes.
- **Compaction is always taken.** It is the only thing that makes a board smaller. A relay that refused it when full could never recover.
- **The disk is measured on a timer, not per update.** A check per update would have to wait for the file system, and updates of one client must stay in order.
- **The reserve is large.** A compaction writes the new log next to the old one before it replaces it, so it needs room of its own.
- **Old pages are disconnected after a refusal.** They do not know `full` and would go on as if their change were stored; reconnecting makes them compare with the server and send it again.

## Still open

- Someone with many addresses can create boards up to the disk reserve. Only a create token or limiting who reaches the server stops that.
- Several large boards in use at once can still exhaust memory when they are opened from many addresses: `MAX_ADDRESS_BYTES` bounds one address, not the relay. Closing this means not holding logs in memory (streaming the welcome from disk) or a bound on boards in use.
- `MAX_ROOM_BYTES` is not in the README, since nobody should need to change it.
