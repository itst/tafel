/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardRecord } from "./db";
import { createBoxItem } from "./model";
import { Workspace } from "./workspace";

const { stored, connections } = vi.hoisted(() => ({
  stored: new Map<string, unknown>(),
  connections: [] as { board: string; createToken: string | undefined }[],
}));

vi.mock("./db", () => ({
  loadBoards: async () => [...stored.values()],
  loadBoard: async (id: string) => stored.get(id),
  saveBoard: async (board: BoardRecord) => void stored.set(board.id, board),
  deleteBoard: async (id: string) => void stored.delete(id),
  saveMerged: async (id: string, update: (record: unknown) => unknown) => void stored.set(id, update(stored.get(id))),
}));

vi.mock("./sync", () => ({
  syncAvailable: () => true,
  SyncClient: class {
    readonly ready = Promise.resolve();
    readonly status = "online";
    constructor(board: string, _doc: unknown, _awareness: unknown, _keys: unknown, createToken: string | undefined) {
      connections.push({ board, createToken });
    }
    destroy(): void {}
  },
}));

const load = (): Promise<Workspace> =>
  Workspace.load(async () => ({ name: "First", items: [createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 })] }));

describe("creating boards on the server", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    localStorage.clear();
  });

  it("asks the server to create a board only when sharing it, not when opening a shared one", async () => {
    const workspace = await load();
    const { id } = workspace.current;
    await workspace.share("correct horse battery", "token");
    expect(connections).toEqual([{ board: id, createToken: "token" }]);

    await workspace.create("Other");
    await workspace.open(id);
    await load();
    expect(connections.slice(1)).toEqual([
      { board: id, createToken: undefined },
      { board: id, createToken: undefined },
    ]);
  });
});
