/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import type { BoardRecord } from "./db";
import { createBoxItem, type Item } from "./model";
import { addMinute, startTimer, stopTimer } from "./moderation";
import { WeakPasswordError, Workspace } from "./workspace";
import { MAX_WRITING_MS } from "./writing";

const { stored, connections, relay } = vi.hoisted(() => ({
  relay: { deletes: true, refuses: undefined as string | undefined, deleted: [] as string[] },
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
    readonly ready: Promise<void> = relay.refuses === undefined ? Promise.resolve() : Promise.reject(relay.refuses);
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
    async deleteBoard(): Promise<boolean> {
      if (relay.deletes) relay.deleted.push(this.connection.board);
      return relay.deletes;
    }
    holdChanged(): void {
      this.connection.holdChanges += 1;
    }
    destroy(): void {}
  },
}));

const load = (): Promise<Workspace> =>
  Workspace.load(async () => ({ name: "First", items: [createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 })] }));

describe("joining on a first visit", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    localStorage.clear();
  });
  const SHARED = "22222222-2222-4222-8222-222222222222";

  it("leaves only the joined board when the starter board was never changed", async () => {
    const workspace = await load();
    await workspace.join(SHARED, "correct horse battery");
    expect(workspace.list.map((board) => board.id)).toEqual([SHARED]);
    expect([...stored.keys()]).toEqual([SHARED]);
  });

  it("keeps a starter board the person changed", async () => {
    const workspace = await load();
    const starter = workspace.current.id;
    workspace.store.commit([...workspace.store.items, createBoxItem("sticky", { x: 200, y: 0, w: 100, h: 100 })]);
    await workspace.join(SHARED, "correct horse battery");
    expect(workspace.list.map((board) => board.id).sort()).toEqual([SHARED, starter].sort());
  });

  it("keeps the boards of a browser that had some before", async () => {
    const first = await load();
    const starter = first.current.id;
    const workspace = await load();
    await workspace.join(SHARED, "correct horse battery");
    expect(workspace.list.map((board) => board.id).sort()).toEqual([SHARED, starter].sort());
  });
});

describe("creating boards on the server", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    localStorage.clear();
  });

  it("refuses a password under 12 characters before anything reaches the server, also when sharing again", async () => {
    const workspace = await load();
    await expect(workspace.share("elevenchars", "")).rejects.toBeInstanceOf(WeakPasswordError);
    expect(connections).toHaveLength(0);
    expect(workspace.current.keys).toBeUndefined();

    await workspace.share("twelve chars", "");
    const { id } = workspace.current;
    relay.deleted.length = 0;
    await expect(workspace.reshare("short", "")).rejects.toBeInstanceOf(WeakPasswordError);
    expect(relay.deleted).toEqual([]);
    expect(workspace.current.id).toBe(id);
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

  it("limits a participant's tools only while a moderator is on the board", async () => {
    const workspace = await sharedBoard();
    const { awareness } = (workspace as unknown as { session: { awareness: Awareness } }).session;
    const moderator = new Awareness(new Y.Doc());
    const arrive = (moderating: boolean): void => {
      moderator.setLocalState({ name: "Fay", moderating });
      applyAwarenessUpdate(awareness, encodeAwarenessUpdate(moderator, [moderator.clientID]), "test");
    };
    workspace.facilitation.settings.setTools(["sticky"]);
    expect(workspace.store.toolsLimited).toBe(false);
    expect(workspace.store.allowsTool("pen")).toBe(true);

    arrive(true);
    expect(workspace.store.toolsLimited).toBe(true);
    expect(workspace.store.allowsTool("pen")).toBe(false);

    arrive(false);
    expect(workspace.store.toolsLimited).toBe(false);
    expect(workspace.store.allowsTool("pen")).toBe(true);
    expect(workspace.facilitation.settings.settings.tools).toEqual(new Set(["sticky"]));
  });

  it("holds a participant's changes during a phase, not a moderator's, and says so to the connection", async () => {
    const workspace = await sharedBoard();
    const [connection] = connections;
    expect(connection.shouldHold()).toBe(false);
    workspace.facilitation.setModerating(true);
    workspace.facilitation.startWriting(undefined);
    expect(workspace.facilitation.writing).toBeDefined();
    expect(connection.shouldHold()).toBe(false);
    const before = connection.holdChanges;
    workspace.facilitation.setModerating(false);
    expect(connection.shouldHold()).toBe(true);
    expect(connection.holdChanges).toBeGreaterThan(before);
    workspace.facilitation.setModerating(true);
    workspace.facilitation.endWriting();
    workspace.facilitation.setModerating(false);
    expect(workspace.facilitation.writing).toBeUndefined();
    expect(connection.shouldHold()).toBe(false);
  });

  it("lets only moderators start and end a phase", async () => {
    const workspace = await sharedBoard();
    workspace.facilitation.startWriting(undefined);
    expect(workspace.facilitation.writing).toBeUndefined();
    workspace.facilitation.setModerating(true);
    workspace.facilitation.startWriting(undefined);
    workspace.facilitation.setModerating(false);
    workspace.facilitation.endWriting();
    expect(workspace.facilitation.writing).toBeDefined();
  });

  it("starts no phase while a voting round is open", async () => {
    const workspace = await sharedBoard();
    workspace.facilitation.setModerating(true);
    workspace.facilitation.voting.start({ votesPerPerson: 3, allowStacking: true }, Date.now());
    workspace.facilitation.startWriting(undefined);
    expect(workspace.facilitation.writing).toBeUndefined();
  });

  it("ends the phase when the moderator's timer runs out", async () => {
    vi.useFakeTimers();
    const workspace = await sharedBoard();
    workspace.facilitation.setModerating(true);
    workspace.facilitation.setTimer(startTimer(60_000, Date.now()));
    workspace.facilitation.startWriting(undefined);
    vi.advanceTimersByTime(59_000);
    expect(workspace.facilitation.writing).toBeDefined();
    vi.advanceTimersByTime(1_100);
    expect(workspace.facilitation.writing).toBeUndefined();
  });

  it("keeps the phase when the timer is stopped, and follows an added minute", async () => {
    vi.useFakeTimers();
    const workspace = await sharedBoard();
    workspace.facilitation.setModerating(true);
    const timer = startTimer(60_000, Date.now());
    workspace.facilitation.setTimer(timer);
    workspace.facilitation.startWriting(undefined);
    workspace.facilitation.setTimer(addMinute(timer, Date.now()));
    vi.advanceTimersByTime(61_000);
    expect(workspace.facilitation.writing).toBeDefined();
    workspace.facilitation.setTimer(stopTimer(workspace.facilitation.timer!.timer, Date.now()));
    vi.advanceTimersByTime(120_000);
    expect(workspace.facilitation.writing).toBeDefined();
  });

  it("releases every browser after 99 minutes even if nobody ends the phase", async () => {
    vi.useFakeTimers();
    const workspace = await sharedBoard();
    const [connection] = connections;
    workspace.facilitation.setModerating(true);
    workspace.facilitation.startWriting(undefined);
    workspace.facilitation.setModerating(false);
    vi.advanceTimersByTime(MAX_WRITING_MS - 1_000);
    expect(connection.shouldHold()).toBe(true);
    const before = connection.holdChanges;
    vi.advanceTimersByTime(1_100);
    expect(connection.shouldHold()).toBe(false);
    expect(connection.holdChanges).toBeGreaterThan(before);
    expect(workspace.facilitation.writing).toBeUndefined();
  });
});

describe("sharing again under a new link", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    localStorage.clear();
    sessionStorage.clear();
    Object.assign(relay, { deletes: true, refuses: undefined, deleted: [] });
  });

  const sharedBoard = async (): Promise<Workspace> => {
    const workspace = await load();
    await workspace.share("correct horse battery", "");
    return workspace;
  };

  it("deletes the old board from the server and shares a copy under a new id, with the old record gone", async () => {
    const workspace = await sharedBoard();
    const old = workspace.current.id;
    const items = workspace.store.items;
    expect(await workspace.reshare("another long password", "token")).toEqual({ oldDeleted: true });
    expect(relay.deleted).toEqual([old]);
    expect(workspace.current.id).not.toBe(old);
    expect(workspace.current.keys).toBeDefined();
    expect(workspace.store.items).toEqual(items);
    expect(workspace.list.map((board) => board.id)).toEqual([workspace.current.id]);
    expect(stored.has(old)).toBe(false);
    expect(connections.at(-1)).toMatchObject({ board: workspace.current.id, createToken: "token" });
  });

  it("keeps the copy as a local board when sharing it fails", async () => {
    const workspace = await sharedBoard();
    const old = workspace.current.id;
    relay.refuses = "denied";
    await expect(workspace.reshare("another long password", "wrong token")).rejects.toMatchObject({ status: "denied" });
    expect(workspace.current.id).not.toBe(old);
    expect(workspace.current.keys).toBeUndefined();
    expect(workspace.store.items).toHaveLength(1);
    expect(workspace.list.map((board) => board.id).sort()).toEqual([old, workspace.current.id].sort());
  });

  it("says when the server kept the old board", async () => {
    const workspace = await sharedBoard();
    relay.deletes = false;
    expect(await workspace.reshare("another long password", "")).toEqual({ oldDeleted: false });
  });

  it("does nothing on a board that is not shared", async () => {
    const workspace = await load();
    const id = workspace.current.id;
    await expect(workspace.reshare("another long password", "")).rejects.toThrow();
    expect(workspace.current.id).toBe(id);
    expect(connections).toEqual([]);
  });

  it("keeps a moderator moderating on the new board, so what they set for participants does not bind them", async () => {
    const workspace = await sharedBoard();
    workspace.facilitation.setModerating(true);
    workspace.facilitation.settings.setTools(["sticky"]);
    await workspace.reshare("another long password", "");
    expect(workspace.facilitation.moderation.moderating).toBe(true);
    expect(workspace.facilitation.guided).toBe(false);
    expect(workspace.facilitation.settings.settings.tools).toEqual(new Set(["sticky"]));
  });

  it("carries no private writing phase into the copy", async () => {
    const workspace = await sharedBoard();
    workspace.facilitation.setModerating(true);
    workspace.facilitation.startWriting(undefined);
    await workspace.reshare("another long password", "");
    expect(workspace.facilitation.writing).toBeUndefined();
    expect(connections.at(-1)!.shouldHold()).toBe(false);
  });
});

describe("duplicating a board", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    localStorage.clear();
    sessionStorage.clear();
    Object.assign(relay, { deletes: true, refuses: undefined, deleted: [] });
  });

  const prepared = async (): Promise<{ workspace: Workspace; frame: Item; hiddenFrame: Item; secret: Item }> => {
    const workspace = await load();
    const frame = createBoxItem("frame", { x: 0, y: 0, w: 500, h: 500 });
    const hiddenFrame = createBoxItem("frame", { x: 600, y: 0, w: 500, h: 500 });
    const secret = createBoxItem("sticky", { x: 650, y: 50, w: 100, h: 100 }, "Secret");
    workspace.store.commit([frame, hiddenFrame, ...workspace.store.items, secret]);
    const { settings } = workspace.facilitation;
    settings.setStart(frame.id);
    settings.setHidden(hiddenFrame.id, true);
    settings.setLayoutLocked(true);
    settings.setTools(["sticky"]);
    workspace.store.setView({ x: 12, y: 34, zoom: 0.5 });
    return { workspace, frame, hiddenFrame, secret };
  };

  it("opens a local copy named after the original, with its items, view and session settings", async () => {
    const { workspace, frame, hiddenFrame } = await prepared();
    const original = workspace.current.id;
    const items = workspace.store.items;
    await workspace.duplicate("all");
    expect(workspace.current.id).not.toBe(original);
    expect(workspace.store.name).toBe("Copy of First");
    expect(workspace.store.items).toEqual(items);
    expect(workspace.store.view).toEqual({ x: 12, y: 34, zoom: 0.5 });
    expect(workspace.facilitation.settings.settings).toEqual({
      start: frame.id,
      hidden: new Set([hiddenFrame.id]),
      layoutLocked: true,
      tools: new Set(["sticky"]),
    });
    expect(workspace.list.map((board) => board.id).sort()).toEqual([original, workspace.current.id].sort());
    expect(stored.has(workspace.current.id)).toBe(true);
    workspace.store.undo();
    expect(workspace.store.items).toEqual(items);
  });

  it("leaves the original alone when the copy changes", async () => {
    const { workspace } = await prepared();
    const original = workspace.current.id;
    const items = workspace.store.items;
    await workspace.duplicate("all");
    workspace.store.commit([]);
    workspace.store.rename("Next group");
    await workspace.open(original);
    expect(workspace.store.items).toEqual(items);
    expect(workspace.store.name).toBe("First");
  });

  it("leaves out sticky notes as asked", async () => {
    const { workspace, frame, hiddenFrame } = await prepared();
    await workspace.duplicate("none");
    expect(workspace.store.items.map((item) => item.id)).toEqual([frame.id, hiddenFrame.id]);
  });

  it("is not shared and carries no votes, results or private writing phase", async () => {
    const workspace = await load();
    await workspace.share("correct horse battery", "");
    workspace.facilitation.setModerating(true);
    workspace.facilitation.voting.start({ votesPerPerson: 3, allowStacking: true }, Date.now());
    workspace.facilitation.voting.end(Date.now());
    workspace.facilitation.voting.start({ votesPerPerson: 3, allowStacking: true }, Date.now());
    workspace.facilitation.voting.cast(workspace.voterId(workspace.facilitation.voting.round!.id), workspace.store.items[0].id);
    workspace.facilitation.settings.startWriting(undefined, Date.now());
    const sharedConnections = connections.length;

    await workspace.duplicate("all");
    expect(workspace.shared).toBe(false);
    expect(workspace.current.keys).toBeUndefined();
    expect(connections).toHaveLength(sharedConnections);
    expect(workspace.facilitation.voting.round).toBeUndefined();
    expect(workspace.facilitation.voting.results).toEqual([]);
    expect(workspace.facilitation.writing).toBeUndefined();
  });

  it("leaves out what a participant cannot see", async () => {
    const { workspace, secret } = await prepared();
    await workspace.share("correct horse battery", "");
    expect(workspace.store.concealed.has(secret.id)).toBe(true);
    await workspace.duplicate("all");
    expect(workspace.store.items.map((item) => item.id)).not.toContain(secret.id);
  });
});
