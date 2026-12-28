/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NodeWebSocket from "ws";
import type { BoardRecord } from "../src/board/db";
import { createBoxItem, type Item } from "../src/board/model";
import { SyncError, Workspace } from "../src/board/workspace";
import { startRelay, type Relay } from "./relay";

const { stored } = vi.hoisted(() => ({ stored: new Map<string, unknown>() }));

vi.mock("../src/board/db", () => ({
  listBoards: async (wanted?: string) => {
    const records = [...stored.values()] as BoardRecord[];
    return {
      boards: records.map(({ state: _state, ...info }) => info),
      opened: records.find((record) => record.id === wanted) ?? records[0],
    };
  },
  loadBoard: async (id: string) => stored.get(id),
  saveBoard: async (board: BoardRecord) => void stored.set(board.id, board),
  deleteBoard: async (id: string) => void stored.delete(id),
  saveMerged: async (id: string, update: (record: unknown) => unknown) => void stored.set(id, update(stored.get(id))),
}));

const PASSWORD = "correct horse battery";
const note = (x: number, text: string): Item => ({ ...createBoxItem("sticky", { x, y: 0, w: 100, h: 100 }), text }) as Item;
const texts = (workspace: Workspace): string[] => workspace.store.items.map((item) => ("text" in item ? item.text : ""));
let relay: Relay;

/** A browser that has never been used. The browsers of one test share the mocked storage, so only ids nobody else stores can be checked there. */
const browser = async (): Promise<Workspace> => {
  stored.clear();
  localStorage.clear();
  sessionStorage.clear();
  return Workspace.load(async () => ({ name: "Welcome", items: [createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 })] }));
};

beforeEach(async () => {
  relay = await startRelay();
  vi.stubGlobal("location", new URL(`http://127.0.0.1:${relay.port}/`));
  vi.stubGlobal("isSecureContext", true);
  // happy-dom's own WebSocket cannot reach a server; the one from `ws` behaves like a browser's here.
  vi.stubGlobal("WebSocket", NodeWebSocket);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await relay.stop();
});

describe("sharing and joining through Workspace, with the real relay", () => {
  it("shares a board, and a second browser joins it with the password and gets its content", async () => {
    const host = await browser();
    host.store.commit([...host.store.items, note(200, "from the host")]);
    await host.share(PASSWORD, "");
    expect(host.status).toBe("online");
    const { id } = host.current;

    const guest = await browser();
    await guest.join(id, PASSWORD);
    expect(guest.current.id).toBe(id);
    expect(guest.status).toBe("online");
    expect(texts(guest)).toContain("from the host");
    expect(guest.list.map((board) => board.id)).toEqual([id]);

    guest.store.commit([...guest.store.items, note(400, "from the guest")]);
    await vi.waitFor(() => expect(texts(host)).toContain("from the guest"));
  });

  it("refuses a wrong password and an unknown board, and leaves no trace of either in the browser", async () => {
    const host = await browser();
    await host.share(PASSWORD, "");
    const { id } = host.current;

    const guest = await browser();
    const before = guest.current.id;
    await expect(guest.join(id, "not the password")).rejects.toMatchObject({ status: "denied" });
    const unknown = "33333333-3333-4333-8333-333333333333";
    await expect(guest.join(unknown, PASSWORD)).rejects.toBeInstanceOf(SyncError);
    expect(guest.current.id).toBe(before);
    expect(guest.list.map((board) => board.id)).toEqual([before]);
    expect(stored.has(unknown)).toBe(false);
  });
});
