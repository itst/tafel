# Relay storage guard (deferred)

Status: for later review. Not needed while the relay is private or runs with `CREATE_TOKEN`.

## Finding

The relay (`server/server.ts`) has no storage limit.

- Each message can be up to `MAX_MESSAGE_BYTES` (100 MB), and the number of log entries per board is unlimited.
- The log only shrinks when a client compacts it (`shouldCompact` in `src/sync.ts`).
- While anyone is connected, a room keeps every log entry in memory (`room.entries`).

## Who can trigger it

- **Without `CREATE_TOKEN`:** anyone can create unlimited boards and fill the disk. AGENTS.md already lists this as a known limit, so a limit per board would not help here.
- **With `CREATE_TOKEN`:** only people you trust create boards, and only people with a board's password can write to it.
- **Normal use stays small:** once the log outweighs the snapshot, compaction keeps it near the snapshot size.

The remaining risk is memory: one huge room could make the relay run out of memory and take every board down with it.

## Suggested fix if the relay becomes public

Add an overall disk guard instead of a limit per board:

- Before appending an `update`, or rewriting the log on `compact`, check the free space in `DATA_DIR` (`fs.statfs`; cache the result for a few seconds).
- Below a threshold (e.g. `MIN_FREE_BYTES`, default 1 GB), answer `denied` and close the socket. This needs no protocol change, because clients already handle `denied`.
- Log a warning so the operator notices.

Optional, against running out of memory: track bytes per room (`room.bytes`, updated on append and compact) and refuse updates above, say, `4 × MAX_BOARD_BYTES`. That needs a client-visible status, so it means a protocol change. Only add it if memory becomes a real problem.

## Tests

In `test/relay.test.ts`, start the relay with a tiny threshold and check that an update is answered with `denied`.
