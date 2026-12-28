import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Awareness } from "y-protocols/awareness";
import { fromBase64, toBase64 } from "../src/base64";
import { BoardDoc } from "../src/board/boardDoc";
import { decrypt, deriveKeys } from "../src/sharing/crypto";
import { SessionDoc } from "../src/session/sessionDoc";
import { SyncClient } from "../src/sharing/sync";
import { Voting } from "../src/session/votingDoc";
import { readRelease } from "./release";
import { startRelay, type Relay } from "./relay";

/**
 * What release 1.0.0 stored must keep opening: a failure here means that people would lose boards or be locked out of
 * shared ones. Never change the fixture to make a test pass.
 */
const release = readRelease("1.0.0");
const [shared, kept] = release.boards;

/** The note was imported at y 60 and then moved down by 20. */
const items = release.exported.items;
const movedItems = items.map((item) => (item.id === "note" ? { ...item, y: 80 } : item));

function expectSharedBoard(board: BoardDoc): void {
  expect(board.name).toBe("Shared in 1.0.0");
  expect(board.items).toEqual(movedItems);
  const { start, hidden, layoutLocked, tools } = new SessionDoc(board).settings;
  expect({ start, hidden: [...hidden], layoutLocked, tools: [...tools!] }).toEqual({ start: "frame", hidden: ["old-frame"], layoutLocked: true, tools: ["sticky"] });
  const voting = new Voting(board);
  expect(voting.round).toMatchObject({ votesPerPerson: 2 });
  expect(voting.progress()).toEqual({ done: 0, voters: 1 });
  expect(voting.results).toHaveLength(1);
  expect(Object.values(voting.results[0].totals)).toEqual([1]);
}

describe("boards saved by 1.0.0", () => {
  it("opens a board stored in the browser with everything on it, in order", () => {
    const board = new BoardDoc(fromBase64(kept.state));
    expect(board.name).toBe("Kept in 1.0.0");
    expect(board.items).toEqual(items);
  });

  it("opens a shared board with its moved item, session settings, running vote and result", () => {
    expectSharedBoard(new BoardDoc(fromBase64(shared.state)));
  });

  it("derives the same key and verifier from the password", async () => {
    const keys = await deriveKeys(release.password, shared.id);
    expect(toBase64(keys.verifier)).toBe(release.verifier);
    const [first] = release.relay.log.split("\n");
    const key = await crypto.subtle.importKey("raw", fromBase64(release.key), "AES-GCM", false, ["decrypt"]);
    const { data } = JSON.parse(first) as { data: string };
    expect(await decrypt(keys.key, fromBase64(data))).toEqual(await decrypt(key, fromBase64(data)));
  });
});

describe("a relay with a board from 1.0.0", () => {
  let relay: Relay;
  let client: SyncClient | undefined;
  afterEach(async () => {
    client?.destroy();
    vi.unstubAllGlobals();
    await relay.stop();
  });

  it("lets people in with the password and hands out the whole board", async () => {
    relay = await startRelay();
    await writeFile(join(relay.dataDir, `${shared.id}.json`), JSON.stringify({ ...release.relay.meta, createdAt: Date.now() }));
    await writeFile(join(relay.dataDir, `${shared.id}.log`), release.relay.log);
    vi.stubGlobal("location", new URL(`http://127.0.0.1:${relay.port}/`));
    const board = new BoardDoc();
    client = new SyncClient(shared.id, board.doc, new Awareness(board.doc), await deriveKeys(release.password, shared.id), undefined, () => {});
    await client.ready;
    await vi.waitFor(() => expectSharedBoard(board));
  });
});
