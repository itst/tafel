/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BoardRecord } from "./db";
import { createBoxItem } from "./model";
import { addMinute, startTimer, stopTimer } from "./moderation";
import { Workspace } from "./workspace";
import { MAX_WRITING_MS } from "./writing";

const { stored, connections } = vi.hoisted(() => ({
  stored: new Map<string, unknown>(),
  connections: [] as { board: string; createToken: string | undefined; shouldHold: () => boolean; holdChanges: number }[],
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
    private readonly connection: (typeof connections)[number];
    constructor(
      board: string,
      _doc: unknown,
      _awareness: unknown,
      _keys: unknown,
      createToken: string | undefined,
      _onStatus: unknown,
      shouldHold: () => boolean = () => false,
    ) {
      this.connection = { board, createToken, shouldHold, holdChanges: 0 };
      connections.push(this.connection);
    }
    holdChanged(): void {
      this.connection.holdChanges += 1;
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
    expect(connections).toMatchObject([{ board: id, createToken: "token" }]);

    await workspace.create("Other");
    await workspace.open(id);
    await load();
    expect(connections.slice(1)).toMatchObject([
      { board: id, createToken: undefined },
      { board: id, createToken: undefined },
    ]);
  });
});

describe("private writing", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  const sharedBoard = async (): Promise<Workspace> => {
    const workspace = await load();
    await workspace.share("correct horse battery", "");
    return workspace;
  };

  it("holds a participant's changes during a phase, not a moderator's, and says so to the connection", async () => {
    const workspace = await sharedBoard();
    const [connection] = connections;
    expect(connection.shouldHold()).toBe(false);
    workspace.setModerating(true);
    workspace.startWriting(undefined);
    expect(workspace.writing).toBeDefined();
    expect(connection.shouldHold()).toBe(false);
    const before = connection.holdChanges;
    workspace.setModerating(false);
    expect(connection.shouldHold()).toBe(true);
    expect(connection.holdChanges).toBeGreaterThan(before);
    workspace.setModerating(true);
    workspace.endWriting();
    workspace.setModerating(false);
    expect(workspace.writing).toBeUndefined();
    expect(connection.shouldHold()).toBe(false);
  });

  it("lets only moderators start and end a phase", async () => {
    const workspace = await sharedBoard();
    workspace.startWriting(undefined);
    expect(workspace.writing).toBeUndefined();
    workspace.setModerating(true);
    workspace.startWriting(undefined);
    workspace.setModerating(false);
    workspace.endWriting();
    expect(workspace.writing).toBeDefined();
  });

  it("starts no phase while a voting round is open", async () => {
    const workspace = await sharedBoard();
    workspace.setModerating(true);
    workspace.voting.start({ votesPerPerson: 3, allowStacking: true }, Date.now());
    workspace.startWriting(undefined);
    expect(workspace.writing).toBeUndefined();
  });

  it("ends the phase when the moderator's timer runs out", async () => {
    vi.useFakeTimers();
    const workspace = await sharedBoard();
    workspace.setModerating(true);
    workspace.setTimer(startTimer(60_000, Date.now()));
    workspace.startWriting(undefined);
    vi.advanceTimersByTime(59_000);
    expect(workspace.writing).toBeDefined();
    vi.advanceTimersByTime(1_100);
    expect(workspace.writing).toBeUndefined();
  });

  it("keeps the phase when the timer is stopped, and follows an added minute", async () => {
    vi.useFakeTimers();
    const workspace = await sharedBoard();
    workspace.setModerating(true);
    const timer = startTimer(60_000, Date.now());
    workspace.setTimer(timer);
    workspace.startWriting(undefined);
    workspace.setTimer(addMinute(timer, Date.now()));
    vi.advanceTimersByTime(61_000);
    expect(workspace.writing).toBeDefined();
    workspace.setTimer(stopTimer(workspace.timer!.timer, Date.now()));
    vi.advanceTimersByTime(120_000);
    expect(workspace.writing).toBeDefined();
  });

  it("releases every browser after 99 minutes even if nobody ends the phase", async () => {
    vi.useFakeTimers();
    const workspace = await sharedBoard();
    const [connection] = connections;
    workspace.setModerating(true);
    workspace.startWriting(undefined);
    workspace.setModerating(false);
    vi.advanceTimersByTime(MAX_WRITING_MS - 1_000);
    expect(connection.shouldHold()).toBe(true);
    const before = connection.holdChanges;
    vi.advanceTimersByTime(1_100);
    expect(connection.shouldHold()).toBe(false);
    expect(connection.holdChanges).toBeGreaterThan(before);
    expect(workspace.writing).toBeUndefined();
  });
});
