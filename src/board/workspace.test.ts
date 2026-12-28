/** @vitest-environment happy-dom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate } from "y-protocols/awareness";
import * as Y from "yjs";
import { BoardDoc } from "./boardDoc";
import { VoterIds } from "../session/voterIds";
import { keepLastChanges, lastChanges } from "./lastChanges";
import { newDraftRef, sealDraft } from "../../shared/drafts";
import { deleteBoard, loadBoard, saveBoard, saveMerged, type BoardRecord } from "./db";
import { createBoxItem, type Item } from "./model";
import { addMinute, startTimer, stopTimer } from "../session/moderation";
import { ReadError, SaveError, WeakPasswordError, Workspace } from "./workspace";
import { MAX_WRITING_MS } from "../session/writing";

const { stored, connections, relay } = vi.hoisted(() => ({
  relay: { deletes: true, refuses: undefined as string | undefined, deleted: [] as string[], waitForReady: undefined as Promise<void> | undefined, flushes: true },
  stored: new Map<string, unknown>(),
  connections: [] as { board: string; createToken: string | undefined; shouldHold: () => boolean; holdChanges: number; doc: Y.Doc; ended: boolean }[],
}));

vi.mock("./db", () => ({
  listBoards: async (wanted?: string) => {
    const records = [...stored.values()] as BoardRecord[];
    return {
      boards: records.map(({ state: _state, ...info }) => info),
      opened: records.find((record) => record.id === wanted) ?? records[0],
    };
  },
  deleteUnchanged: async (id: string, stamp: number) => {
    const record = stored.get(id) as BoardRecord | undefined;
    return record?.updatedAt === stamp && stored.delete(id);
  },
  loadBoard: vi.fn(async (id: string) => stored.get(id)),
  saveBoard: vi.fn(async (board: BoardRecord) => void stored.set(board.id, board)),
  deleteBoard: vi.fn(async (id: string, replacement?: BoardRecord) => {
    stored.delete(id);
    if (replacement) stored.set(replacement.id, replacement);
  }),
  saveMerged: vi.fn(async (id: string, update: (record: unknown) => unknown) => void stored.set(id, update(stored.get(id)))),
}));

vi.mock("../sharing/sync", () => ({
  syncAvailable: () => true,
  SyncClient: class {
    private end!: (status: string) => void;
    readonly ready: Promise<void> = Promise.race([
      relay.waitForReady ?? (relay.refuses === undefined ? Promise.resolve() : Promise.reject(relay.refuses)),
      new Promise<void>((_, reject) => (this.end = reject)),
    ]);
    readonly status = "online";
    private readonly connection: (typeof connections)[number];
    constructor(
      board: string,
      doc: Y.Doc,
      _awareness: unknown,
      _keys: unknown,
      createToken: string | undefined,
      _onStatus: unknown,
      shouldHold: () => boolean = () => false,
    ) {
      this.connection = { board, createToken, shouldHold, holdChanges: 0, doc, ended: false };
      this.ready.catch(() => undefined);
      connections.push(this.connection);
    }
    async flush(): Promise<boolean> {
      return relay.flushes;
    }
    async deleteBoard(): Promise<boolean> {
      if (relay.deletes) relay.deleted.push(this.connection.board);
      return relay.deletes;
    }
    holdChanged(): void {
      this.connection.holdChanges += 1;
    }
    destroy(): void {
      this.connection.ended = true;
      this.end("offline");
    }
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

describe("calling off a join", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    localStorage.clear();
  });
  afterEach(() => {
    relay.waitForReady = undefined;
  });
  const SHARED = "22222222-2222-4222-8222-222222222222";

  const expectOnly = (workspace: Workspace, id: string): void => {
    expect(workspace.current.id).toBe(id);
    expect(workspace.list.map((board) => board.id)).toEqual([id]);
    expect([...stored.keys()]).toEqual([id]);
  };

  it("ends the connection and keeps the open board while the relay has not answered", async () => {
    const workspace = await load();
    const open = workspace.current.id;
    let answer = (): void => {};
    relay.waitForReady = new Promise((done) => (answer = done));
    const cancelled = new AbortController();
    const joining = workspace.join(SHARED, "correct horse battery", cancelled.signal);
    const outcome = expect(joining).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(connections).toHaveLength(1));
    cancelled.abort();
    answer();
    await outcome;
    expect(connections[0]!.ended).toBe(true);
    expectOnly(workspace, open);
  });

  it("does not connect when it is called off before the keys are ready", async () => {
    const workspace = await load();
    const open = workspace.current.id;
    const cancelled = new AbortController();
    const joining = workspace.join(SHARED, "correct horse battery", cancelled.signal);
    cancelled.abort();
    await expect(joining).rejects.toMatchObject({ name: "AbortError" });
    expect(connections).toHaveLength(0);
    expectOnly(workspace, open);
  });

  it("does not store the board when it is called off while the open one is saved", async () => {
    const workspace = await load();
    const open = workspace.current.id;
    const cancelled = new AbortController();
    workspace.store.commit([...workspace.store.items, createBoxItem("sticky", { x: 200, y: 0, w: 100, h: 100 })]);
    vi.mocked(saveMerged).mockImplementationOnce(async (id, update) => {
      cancelled.abort();
      stored.set(id, update(stored.get(id) as BoardRecord));
    });
    await expect(workspace.join(SHARED, "correct horse battery", cancelled.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(connections[0]!.ended).toBe(true);
    expectOnly(workspace, open);
  });
});

describe("the order of the boards", () => {
  beforeEach(() => {
    stored.clear();
    localStorage.clear();
    vi.useFakeTimers({ toFake: ["Date"] });
  });
  afterEach(() => void vi.useRealTimers());

  it("lists the board opened last first, also after a reload, and forgets deleted ones", async () => {
    vi.setSystemTime(1000);
    const workspace = await load();
    const first = workspace.current.id;
    vi.setSystemTime(2000);
    await workspace.create("Second");
    const second = workspace.current.id;
    expect(workspace.list.map((board) => board.id)).toEqual([second, first]);
    vi.setSystemTime(3000);
    await workspace.open(first);
    expect(workspace.list.map((board) => board.id)).toEqual([first, second]);
    expect((await load()).list.map((board) => board.id)).toEqual([first, second]);
    await workspace.remove(first);
    expect(localStorage.getItem(`tafel:opened:${first}`)).toBeNull();
    expect(localStorage.getItem(`tafel:opened:${second}`)).not.toBeNull();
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
    expect(await workspace.reshare("another long password", "token")).toEqual({ oldDeleted: true, stored: true });
    expect(relay.deleted).toEqual([old]);
    expect(workspace.current.id).not.toBe(old);
    expect(workspace.current.keys).toBeDefined();
    expect(workspace.store.items).toEqual(items);
    expect(workspace.list.map((board) => board.id)).toEqual([workspace.current.id]);
    expect(stored.has(old)).toBe(false);
    expect(connections.at(-1)).toMatchObject({ board: workspace.current.id, createToken: "token" });
  });

  it("keeps the copy as a local board and the old board on the relay when sharing the copy fails", async () => {
    const workspace = await sharedBoard();
    const old = workspace.current.id;
    relay.refuses = "denied";
    await expect(workspace.reshare("another long password", "wrong token")).rejects.toMatchObject({ status: "denied" });
    expect(relay.deleted).toEqual([]);
    expect(workspace.current.id).not.toBe(old);
    expect(workspace.current.keys).toBeUndefined();
    expect(workspace.store.items).toHaveLength(1);
    expect(workspace.list.map((board) => board.id).sort()).toEqual([old, workspace.current.id].sort());
  });

  it("says when the server kept the old board", async () => {
    const workspace = await sharedBoard();
    relay.deletes = false;
    expect(await workspace.reshare("another long password", "")).toEqual({ oldDeleted: false, stored: true });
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

describe("when this browser cannot store a board", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    relay.deleted.length = 0;
    localStorage.clear();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  const full = (): Promise<never> => Promise.reject(new Error("Full"));
  const storedName = (id: string): string => (stored.get(id) as BoardRecord).name;

  /** A workspace with two boards, the second one open and renamed without that being stored. */
  const withUnsavedWork = async (): Promise<{ workspace: Workspace; first: string; second: string }> => {
    const workspace = await load();
    const first = workspace.current.id;
    await workspace.create("Second");
    workspace.store.rename("Unsaved work");
    return { workspace, first, second: workspace.current.id };
  };

  it("stays on a board whose changes could not be saved, and saves them once storage works again", async () => {
    const { workspace, first, second } = await withUnsavedWork();
    const reported = vi.fn();
    workspace.onSaveError(reported);
    vi.mocked(saveMerged).mockImplementationOnce(full);
    await expect(workspace.open(first)).rejects.toBeInstanceOf(SaveError);
    expect(workspace.current.id).toBe(second);
    expect(workspace.store.name).toBe("Unsaved work");
    expect(reported).toHaveBeenCalledTimes(1);
    await workspace.open(first);
    expect(workspace.current.id).toBe(first);
    expect(storedName(second)).toBe("Unsaved work");
  });

  it("stays when a save that was already under way fails while another board is opened", async () => {
    const { workspace, first, second } = await withUnsavedWork();
    let fail!: (error: Error) => void;
    vi.mocked(saveMerged).mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)));
    const saving = workspace.saveNow();
    const opening = workspace.open(first);
    await vi.waitFor(() => expect(fail).toBeDefined());
    vi.mocked(saveMerged).mockImplementationOnce(full);
    fail(new Error("Late"));
    await expect(saving).rejects.toThrow();
    await expect(opening).rejects.toBeInstanceOf(SaveError);
    expect(workspace.current.id).toBe(second);
  });

  it("leaves such a board when the person agrees to lose the changes", async () => {
    const { workspace, first } = await withUnsavedWork();
    const asked: string[] = [];
    workspace.confirmLeaving((name) => {
      asked.push(name);
      return true;
    });
    vi.mocked(saveMerged).mockImplementationOnce(full);
    await workspace.open(first);
    expect(workspace.current.id).toBe(first);
    expect(asked).toEqual(["Unsaved work"]);
  });

  it("waits for the answer, and stays on the board when it is no", async () => {
    const { workspace, first, second } = await withUnsavedWork();
    let answer!: (leave: boolean) => void;
    workspace.confirmLeaving(() => new Promise((resolve) => (answer = resolve)));
    vi.mocked(saveMerged).mockImplementationOnce(full);
    const opening = workspace.open(first);
    await vi.waitFor(() => expect(answer).toBeDefined());
    expect(workspace.current.id).toBe(second);
    answer(false);
    await expect(opening).rejects.toBeInstanceOf(SaveError);
    expect(workspace.current.id).toBe(second);
  });

  it("does not lose changes of the board that opened in the meantime", async () => {
    const { workspace, first, second } = await withUnsavedWork();
    let answer!: (leave: boolean) => void;
    workspace.confirmLeaving(() => new Promise((resolve) => (answer = resolve)));
    vi.mocked(saveMerged).mockImplementationOnce(full);
    const opening = workspace.create("Third");
    await vi.waitFor(() => expect(answer).toBeDefined());
    await workspace.remove(second);
    expect(workspace.current.id).toBe(first);
    workspace.store.rename("Changed meanwhile");
    answer(true);
    await opening;
    expect(storedName(first)).toBe("Changed meanwhile");
  });

  it("does not carry one board's unsaved changes over to the next board", async () => {
    const { workspace, first, second } = await withUnsavedWork();
    workspace.confirmLeaving(() => true);
    vi.mocked(saveMerged).mockImplementationOnce(full);
    await workspace.open(first);
    vi.mocked(saveMerged).mockClear();
    await workspace.open(second);
    expect(saveMerged).not.toHaveBeenCalled();
  });

  it("neither lists nor opens a new board that could not be stored", async () => {
    const workspace = await load();
    const original = workspace.current;
    const reported = vi.fn();
    workspace.onSaveError(reported);
    vi.mocked(saveBoard).mockImplementationOnce(full);
    await expect(workspace.create("New")).rejects.toBeInstanceOf(SaveError);
    expect(workspace.current).toBe(original);
    expect(workspace.list).toEqual([original]);
    expect(reported).toHaveBeenCalledTimes(1);
  });

  it("keeps a board listed and open when deleting it fails", async () => {
    const { workspace, second } = await withUnsavedWork();
    vi.mocked(deleteBoard).mockImplementationOnce(full);
    await expect(workspace.remove(second)).rejects.toBeInstanceOf(SaveError);
    expect(workspace.current.id).toBe(second);
    expect(workspace.has(second)).toBe(true);
    await workspace.saveNow();
    expect(storedName(second)).toBe("Unsaved work");
  });

  it("replaces the last board in one step, so a failure leaves it as it was", async () => {
    const workspace = await load();
    const original = workspace.current.id;
    vi.mocked(deleteBoard).mockImplementationOnce(full);
    await expect(workspace.remove(original)).rejects.toBeInstanceOf(SaveError);
    expect(workspace.list.map((board) => board.id)).toEqual([original]);
    expect(saveBoard).toHaveBeenCalledTimes(1);
    await workspace.remove(original);
    expect(workspace.current.id).not.toBe(original);
    expect([...stored.keys()]).toEqual([workspace.current.id]);
  });

  it("still opens a joined board when the untouched starter board cannot be deleted", async () => {
    const workspace = await load();
    const starter = workspace.current.id;
    vi.mocked(deleteBoard).mockImplementationOnce(full);
    await workspace.join("22222222-2222-4222-8222-222222222222", "correct horse battery");
    expect(workspace.current.id).toBe("22222222-2222-4222-8222-222222222222");
    expect(workspace.has(starter)).toBe(true);
  });

  it("keeps the old shared board on the relay when its copy cannot be stored", async () => {
    const workspace = await load();
    const original = workspace.current.id;
    await workspace.share("correct horse battery", "");
    vi.mocked(saveBoard).mockImplementationOnce(full);
    await expect(workspace.reshare("another long password", "")).rejects.toBeInstanceOf(SaveError);
    expect(relay.deleted).toEqual([]);
    expect(workspace.current.id).toBe(original);
    expect(workspace.shared).toBe(true);
  });

  it("reports why sharing failed even when the board cannot be saved afterwards", async () => {
    const workspace = await load();
    relay.refuses = "denied";
    vi.mocked(saveMerged).mockImplementationOnce(full);
    await expect(workspace.share("correct horse battery", "")).rejects.toMatchObject({ status: "denied" });
    relay.refuses = undefined;
  });

  it("saves a change made while the board was being saved before it opens another board", async () => {
    const { workspace, first, second } = await withUnsavedWork();
    let commit!: () => void;
    vi.mocked(saveMerged).mockImplementationOnce(async (id, update) => {
      stored.set(id, update(stored.get(id) as BoardRecord));
      await new Promise<void>((resolve) => (commit = resolve));
    });
    const opening = workspace.open(first);
    await vi.waitFor(() => expect(commit).toBeDefined());
    workspace.store.rename("Late edit");
    commit();
    await opening;
    expect(workspace.current.id).toBe(first);
    expect(storedName(second)).toBe("Late edit");
  });

  it("keeps changes unsaved when the person agreed to lose them for a new board that could not be stored", async () => {
    const { workspace, first, second } = await withUnsavedWork();
    workspace.confirmLeaving(() => true);
    vi.mocked(saveMerged).mockImplementationOnce(full);
    vi.mocked(saveBoard).mockImplementationOnce(full);
    await expect(workspace.create("Third")).rejects.toBeInstanceOf(SaveError);
    expect(workspace.current.id).toBe(second);
    await workspace.open(first);
    expect(storedName(second)).toBe("Unsaved work");
  });

  it("asks only once before it leaves an unsavable board for a new one", async () => {
    const { workspace, second } = await withUnsavedWork();
    const ask = vi.fn(() => true);
    workspace.confirmLeaving(ask);
    vi.mocked(saveMerged).mockImplementation(full);
    await workspace.create("Third");
    vi.mocked(saveMerged).mockRestore();
    expect(workspace.current.id).not.toBe(second);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("keeps the old record of a board shared again while the new link's key is not stored", async () => {
    const workspace = await load();
    await workspace.share("correct horse battery", "");
    const old = workspace.current.id;
    vi.mocked(saveMerged).mockImplementationOnce(full);
    expect(await workspace.reshare("another long password", "")).toEqual({ oldDeleted: false, stored: false });
    expect(workspace.current.id).not.toBe(old);
    expect(workspace.shared).toBe(true);
    expect(stored.has(old)).toBe(true);
    expect(workspace.has(old)).toBe(true);
    await workspace.saveNow();
    expect((stored.get(workspace.current.id) as BoardRecord).keys).toBeDefined();
  });

  it("says when a board is shared but that could not be stored", async () => {
    const workspace = await load();
    vi.mocked(saveMerged).mockImplementationOnce(full);
    expect(await workspace.share("correct horse battery", "")).toBe(false);
    expect(await (await load()).share("correct horse battery", "")).toBe(true);
  });

  it("stays on the open board and says so when another board cannot be read", async () => {
    const { workspace, first, second } = await withUnsavedWork();
    const reported = vi.fn();
    workspace.onReadError(reported);
    vi.mocked(loadBoard).mockImplementationOnce(full);
    await expect(workspace.open(first)).rejects.toBeInstanceOf(ReadError);
    expect(workspace.current.id).toBe(second);
    expect(reported).toHaveBeenCalledTimes(1);
  });

  it("keeps the open board when the one to follow it cannot be read", async () => {
    const { workspace, second } = await withUnsavedWork();
    vi.mocked(loadBoard).mockImplementationOnce(full);
    await expect(workspace.remove(second)).rejects.toBeInstanceOf(ReadError);
    expect(workspace.current.id).toBe(second);
    expect(stored.has(second)).toBe(true);
  });
});

describe("a board deleted in another tab of this browser", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    localStorage.clear();
  });

  /** Two tabs with the boards "First" and "Second", the second one open in `here`. */
  const twoTabs = async (): Promise<{ here: Workspace; there: Workspace; first: string; second: string }> => {
    const there = await load();
    const first = there.current.id;
    await there.create("Second");
    const second = there.current.id;
    await there.open(first);
    const here = await load();
    await here.open(second);
    return { here, there, first, second };
  };

  it("makes way for another board and is not saved back", async () => {
    const { here, there, first, second } = await twoTabs();
    here.store.rename("Still typing");
    await there.remove(second);
    await vi.waitFor(() => expect(here.current.id).toBe(first));
    expect(here.has(second)).toBe(false);
    await here.saveNow();
    expect([...stored.keys()]).toEqual([first]);
  });

  it("stays deleted when the other tab was just saving it", async () => {
    const { here, there, first, second } = await twoTabs();
    let commit!: () => void;
    vi.mocked(saveMerged).mockImplementationOnce(async (id, update) => {
      await new Promise<void>((resolve) => (commit = resolve));
      stored.set(id, update(stored.get(id) as BoardRecord));
    });
    here.store.rename("Still typing");
    const saving = here.saveNow();
    await vi.waitFor(() => expect(commit).toBeDefined());
    await there.remove(second);
    commit();
    await saving;
    await vi.waitFor(() => expect(here.current.id).toBe(first));
    expect([...stored.keys()]).toEqual([first]);
  });

  it("tells the person which board went, after an open text edit was committed", async () => {
    const { here, there, second } = await twoTabs();
    const seen: string[] = [];
    here.beforeLeave(() => seen.push("leaving"));
    here.onDeletedElsewhere((name) => seen.push(name));
    await there.remove(second);
    await vi.waitFor(() => expect(seen).toEqual(["leaving", "Second"]));
  });

  it("leaves the list of a tab that shows another board", async () => {
    const { here, there, first, second } = await twoTabs();
    const told = vi.fn();
    there.onDeletedElsewhere(told);
    await here.open(first);
    await here.remove(second);
    await vi.waitFor(() => expect(there.has(second)).toBe(false));
    expect(there.current.id).toBe(first);
    expect(told).not.toHaveBeenCalled();
  });

  it("opens the same new board in both tabs when it was the only one", async () => {
    const there = await load();
    const here = await load();
    const only = there.current.id;
    await there.remove(only);
    await vi.waitFor(() => expect(here.current.id).toBe(there.current.id));
    expect(here.list.map((board) => board.id)).toEqual([there.current.id]);
    expect([...stored.keys()]).toEqual([there.current.id]);
  });
});

describe("saving during steady changes", () => {
  beforeEach(() => {
    stored.clear();
    localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => void vi.useRealTimers());

  const storedIds = ({ current }: Workspace): string[] => new BoardDoc((stored.get(current.id) as BoardRecord).state).items.map(({ id }) => id);
  const addNote = ({ store }: Workspace): string => {
    const note = createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 });
    store.commit([...store.items, note]);
    return note.id;
  };

  /** How often this board was saved; boards of earlier tests may still save by their own timers. */
  const savesOf = ({ current }: Workspace): number => vi.mocked(saveMerged).mock.calls.filter(([id]) => id === current.id).length;

  it("stores a change after a few seconds even when the changes never pause", async () => {
    const workspace = await load();
    const first = addNote(workspace);
    for (let passed = 0; passed < 5000; passed += 100) {
      await vi.advanceTimersByTimeAsync(100);
      addNote(workspace);
    }
    expect(storedIds(workspace)).toContain(first);
  });

  it("waits for a pause in a short run of changes", async () => {
    const workspace = await load();
    await workspace.saveNow();
    vi.mocked(saveMerged).mockClear();
    for (let i = 0; i < 10; i++) {
      addNote(workspace);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(savesOf(workspace)).toBe(0);
    await vi.advanceTimersByTimeAsync(400);
    expect(savesOf(workspace)).toBe(1);
  });

  it("does not rewrite the board while someone keeps panning", async () => {
    const workspace = await load();
    await workspace.saveNow();
    vi.mocked(saveMerged).mockClear();
    for (let i = 0; i < 100; i++) {
      workspace.store.setView({ x: i, y: 0, zoom: 1 });
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(savesOf(workspace)).toBe(0);
  });
});

describe("changes made right before the page is left", () => {
  beforeEach(() => {
    stored.clear();
    localStorage.clear();
  });
  afterEach(() => void vi.restoreAllMocks());

  const kept = ({ current }: Workspace): string | null => localStorage.getItem(`tafel:last-changes:${current.id}`);
  const note = (x: number): Item => createBoxItem("sticky", { x, y: 0, w: 100, h: 100 });
  /** The browser drops a save that is still reading when the page goes. */
  const pageGoes = (): void => {
    vi.mocked(saveMerged).mockImplementationOnce(() => new Promise(() => undefined));
    window.dispatchEvent(new Event("pagehide"));
  };
  const ids = (workspace: Workspace): string[] => workspace.store.items.map(({ id }) => id);

  it("are there when the board opens again, and are then stored", async () => {
    const workspace = await load();
    const added = note(200);
    workspace.store.commit([...workspace.store.items, added]);
    pageGoes();
    const next = await load();
    expect(ids(next)).toContain(added.id);
    await next.saveNow();
    expect(kept(next)).toBeNull();
    expect(ids(await load())).toContain(added.id);
  });

  it("survive when a save was already under way", async () => {
    const workspace = await load();
    const added = note(200);
    workspace.store.commit([...workspace.store.items, added]);
    vi.mocked(saveMerged).mockImplementationOnce(() => new Promise(() => undefined));
    void workspace.saveNow();
    await Promise.resolve();
    window.dispatchEvent(new Event("pagehide"));
    expect(ids(await load())).toContain(added.id);
  });

  it("include deletions and a new name", async () => {
    const workspace = await load();
    workspace.store.commit([]);
    workspace.store.rename("Renamed");
    pageGoes();
    const next = await load();
    expect(next.store.items).toEqual([]);
    expect(next.current.name).toBe("Renamed");
  });

  it("of two tabs are both kept", async () => {
    const one = await load();
    const two = await load();
    const [a, b] = [note(200), note(400)];
    one.store.commit([...one.store.items, a]);
    two.store.commit([...two.store.items, b]);
    vi.mocked(saveMerged).mockImplementation(() => new Promise(() => undefined));
    window.dispatchEvent(new Event("pagehide"));
    vi.mocked(saveMerged).mockImplementation(async (id, update) => void stored.set(id, update(stored.get(id) as BoardRecord)));
    expect(ids(await load())).toEqual(expect.arrayContaining([a.id, b.id]));
  });

  it("leave nothing behind when nothing is unsaved", async () => {
    const workspace = await load();
    await workspace.saveNow();
    window.dispatchEvent(new Event("pagehide"));
    expect(kept(workspace)).toBeNull();
  });

  it("go with a deleted board", async () => {
    const workspace = await load();
    const { id } = workspace.current;
    localStorage.setItem(`tafel:last-changes:${id}`, "AAA=");
    await workspace.remove(id);
    expect(localStorage.getItem(`tafel:last-changes:${id}`)).toBeNull();
  });

  it("never keep a board from opening or saving when they are damaged", async () => {
    const workspace = await load();
    for (const damaged of ["not base64!", "////"]) {
      localStorage.setItem(`tafel:last-changes:${workspace.current.id}`, damaged);
      const next = await load();
      expect(next.store.items).toHaveLength(1);
      await next.saveNow();
      expect(kept(next)).toBeNull();
    }
  });
});

describe("interrupted sharing and recovery", () => {
  beforeEach(() => {
    stored.clear();
    connections.length = 0;
    localStorage.clear();
    sessionStorage.clear();
    Object.assign(relay, { deletes: true, refuses: undefined, deleted: [], waitForReady: undefined, flushes: true });
  });
  afterEach(() => {
    relay.waitForReady = undefined;
    vi.unstubAllGlobals();
  });

  function delayReady(): { resolve: () => void; reject: (status: string) => void } {
    let resolve!: () => void;
    let reject!: (status: string) => void;
    relay.waitForReady = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
    relay.waitForReady.catch(() => undefined);
    return { resolve, reject };
  }

  it("keeps a previous draft with edits in recovery storage", async () => {
    const workspace = await load();
    const ref = newDraftRef();
    const old = BoardDoc.fromItems("Draft one", []);
    const id = crypto.randomUUID();
    await saveBoard({ id, name: old.name, view: workspace.store.view, updatedAt: 10,
      draft: { id: ref.id, revision: 1, openedAt: 10 }, state: old.encode() });
    const vector = old.vector;
    old.rename("Recovered edit");
    keepLastChanges(id, old.encode(vector));
    const sealed = await sealDraft({ format: "tafel", version: 1, name: "Draft two", items: [], revision: 2 }, ref.key);
    vi.stubGlobal("fetch", async () => new Response(sealed));
    expect(await workspace.openDraft(ref)).toBe("kept");
    expect(await loadBoard(id)).toBeDefined();
    expect(workspace.has(id)).toBe(true);
    expect(lastChanges(id)).toBeDefined();
    await workspace.open(id);
    expect(workspace.store.name).toBe("Recovered edit");
    old.destroy();
  });

  it("stores edits arriving during resharing before removing the old record", async () => {
    const workspace = await load();
    await workspace.share("correct horse battery", "");
    const oldId = workspace.current.id;
    const old = connections[0].doc;
    const ready = delayReady();
    const resharing = workspace.reshare("another long password", "");
    await vi.waitFor(() => expect(connections).toHaveLength(2));
    old.getMap("meta").set("name", "Late remote change");
    ready.resolve();
    expect(await resharing).toEqual({ oldDeleted: true, stored: true });
    const saved = new BoardDoc((await loadBoard(workspace.current.id))!.state);
    expect(saved.name).toBe("Late remote change");
    expect(stored.has(oldId)).toBe(false);
    saved.destroy();
  });

  it("does not delete the original when the replacement relay has not confirmed persistence", async () => {
    const workspace = await load();
    await workspace.share("correct horse battery", "");
    const oldId = workspace.current.id;
    relay.flushes = false;
    expect(await workspace.reshare("another long password", "")).toEqual({ oldDeleted: false, stored: true });
    expect(relay.deleted).toEqual([]);
    expect(stored.has(oldId)).toBe(true);
  });

  it("clears unconfirmed keys after a refused share overlaps autosave", async () => {
    const workspace = await load();
    const id = workspace.current.id;
    workspace.store.rename("Edit before Share");
    const ready = delayReady();
    const sharing = workspace.share("correct horse battery", "");
    const refused = expect(sharing).rejects.toMatchObject({ status: "denied" });
    await vi.waitFor(() => expect(connections).toHaveLength(1));
    await workspace.saveNow();
    expect((stored.get(id) as BoardRecord).keys).toBeUndefined();
    ready.reject("denied");
    await refused;
    expect(workspace.shared).toBe(false);
    expect((stored.get(id) as BoardRecord).keys).toBeUndefined();
    const reloaded = await load();
    expect(reloaded.current.id).toBe(id);
    expect(reloaded.shared).toBe(false);
    expect(reloaded.status).toBeUndefined();
  });

  it("counts a board as shared only once the relay lets it in, and then stores its keys", async () => {
    const workspace = await load();
    const id = workspace.current.id;
    const ready = delayReady();
    const sharing = workspace.share("correct horse battery", "");
    await vi.waitFor(() => expect(connections).toHaveLength(1));
    expect(workspace.shared).toBe(false);
    await workspace.saveNow();
    ready.resolve();
    expect(await sharing).toBe(true);
    expect(workspace.shared).toBe(true);
    expect((stored.get(id) as BoardRecord).keys).toBeDefined();
    expect((await load()).shared).toBe(true);
  });

  it("connects a second open tab when its local board becomes shared", async () => {
    const first = await load();
    const other = await load();
    await first.share("correct horse battery", "");
    other.store.rename("Another edit");
    await other.saveNow();
    expect(other.shared).toBe(true);
    expect(other.status).toBe("online");
    expect(connections.map(({ createToken }) => createToken)).toEqual(["", undefined]);
    await other.saveNow();
    expect(connections).toHaveLength(2);
  });

  it("gives up its own share when another tab has shared the board", async () => {
    const first = await load();
    const other = await load();
    delayReady();
    const sharing = expect(other.share("another long password", "")).rejects.toMatchObject({ status: "offline" });
    await vi.waitFor(() => expect(connections).toHaveLength(1));
    relay.waitForReady = undefined;
    await first.share("correct horse battery", "");
    await other.saveNow();
    await sharing;
    expect(other.shared).toBe(true);
    expect(other.status).toBe("online");
    expect(connections.map(({ ended }) => ended)).toEqual([true, false, false]);
  });

  it("keeps the connection of a second try when the first one ends", async () => {
    const workspace = await load();
    const stalled = delayReady();
    const first = expect(workspace.share("correct horse battery", "")).rejects.toMatchObject({ status: "offline" });
    await vi.waitFor(() => expect(connections).toHaveLength(1));
    relay.waitForReady = undefined;
    expect(await workspace.share("correct horse battery", "")).toBe(true);
    stalled.reject("offline");
    await first;
    expect(workspace.shared).toBe(true);
    expect(workspace.status).toBe("online");
    expect(connections.map(({ ended }) => ended)).toEqual([true, false]);
  });

  it("connects only the last of two shares started at once", async () => {
    const workspace = await load();
    const first = expect(workspace.share("correct horse battery", "")).rejects.toMatchObject({ status: "offline" });
    expect(await workspace.share("another long password", "")).toBe(true);
    await first;
    expect(connections).toHaveLength(1);
    expect(workspace.status).toBe("online");
  });

  it("ends a share whose board is left", async () => {
    const workspace = await load();
    delayReady();
    const sharing = expect(workspace.share("correct horse battery", "")).rejects.toMatchObject({ status: "offline" });
    await vi.waitFor(() => expect(connections).toHaveLength(1));
    await workspace.create("Next");
    await sharing;
    expect(workspace.current.name).toBe("Next");
    expect(workspace.status).toBeUndefined();
  });

  it("remembers the password of a share until the relay confirms it", async () => {
    const workspace = await load();
    expect(workspace.unconfirmedPassword).toBeUndefined();
    const ready = delayReady();
    const sharing = workspace.share("correct horse battery", "");
    expect(workspace.unconfirmedPassword).toBe("correct horse battery");
    await expect(workspace.share("short", "")).rejects.toThrow(WeakPasswordError);
    expect(workspace.unconfirmedPassword).toBe("correct horse battery");
    ready.resolve();
    await sharing;
    expect(workspace.unconfirmedPassword).toBeUndefined();
  });

  it("does not give a new voting allowance to the same person after resharing", async () => {
    const workspace = await load();
    await workspace.share("correct horse battery", "");
    const { voting } = workspace.facilitation;
    const round = voting.start({ votesPerPerson: 1, allowStacking: false }, Date.now());
    const item = workspace.store.items[0].id;
    expect(voting.cast(workspace.voterId(round.id), item)).toBe(true);
    await workspace.reshare("another long password", "");
    const { voting: copied } = workspace.facilitation;
    expect(copied.cast(workspace.voterId(round.id), item)).toBe(false);
    expect(copied.retract(workspace.voterId(round.id), item)).toBe(true);
  });

  it("does not give a participant who joins the board shared again a new voting allowance", async () => {
    const moderator = await load();
    await moderator.share("correct horse battery", "");
    const round = moderator.facilitation.voting.start({ votesPerPerson: 1, allowStacking: false }, Date.now());
    const item = moderator.store.items[0].id;
    const participantVote = (): boolean => moderator.facilitation.voting.cast(new VoterIds().of(moderator.current.id, round.id), item);
    expect(participantVote()).toBe(true);
    await moderator.reshare("another long password", "");
    expect(participantVote()).toBe(false);
  });
});
