import { Awareness } from "y-protocols/awareness";
import { BoardDoc } from "./boardDoc";
import { deriveKeys } from "./crypto";
import { deleteBoard, loadBoard, loadBoards, saveBoard, saveMerged, type BoardInfo, type BoardRecord } from "./db";
import { newId, type Item, type Point } from "./model";
import { isColor, peerName, point } from "./sanitize";
import { Store, type Peer } from "./store";
import { SyncClient, syncAvailable, type SyncStatus } from "./sync";
import { TabSync } from "./tabSync";

const LAST_BOARD_KEY = "tafel:last-board";
const DISPLAY_NAME_KEY = "tafel:display-name";
const CREATE_TOKEN_KEY = "tafel:create-token";
const SAVE_DELAY_MS = 400;
const PEER_COLORS = ["#e53935", "#8e24aa", "#3949ab", "#039be5", "#00897b", "#7cb342", "#fb8c00", "#6d4c41"];

type Session = { record: BoardInfo; board: BoardDoc; awareness: Awareness; tabs: TabSync; sync?: SyncClient };
type AwarenessState = { name?: unknown; color?: unknown; cursor?: unknown };

export class SyncError extends Error {
  constructor(readonly status: SyncStatus) {
    super(`Sync failed: ${status}`);
  }
}

function newInfo(board: BoardDoc, id: string = newId()): BoardInfo {
  return { id, name: board.name, view: { x: 0, y: 0, zoom: 1 }, updatedAt: Date.now() };
}

const withState = (info: BoardInfo, board: BoardDoc): BoardRecord => ({ ...info, state: board.encode() });

/** Owns all boards in this browser, the open board's session, local persistence and sharing. */
export class Workspace {
  readonly store: Store;
  /** True when this browser had no boards before this page load, so it starts on the board `load`'s `starter` made. */
  readonly firstVisit: boolean;
  /** Every board in this browser, without content: a board's content is read from storage when it opens. */
  private readonly records: Map<string, BoardInfo>;
  private session: Session;
  /** What changed since the last save: only the view, or the board itself (which saves the view too). */
  private unsaved?: "view" | "state";
  private timer?: ReturnType<typeof setTimeout>;
  private readonly listeners = new Set<() => void>();
  private readonly leaveListeners = new Set<() => void>();
  private readonly saveErrorListeners = new Set<() => void>();

  private constructor(records: BoardRecord[], firstVisit: boolean) {
    this.firstVisit = firstVisit;
    const lastId = localStorage.getItem(LAST_BOARD_KEY);
    const opened = records.find((record) => record.id === lastId) ?? records[0];
    this.records = new Map(records.map(({ state: _state, ...info }) => [info.id, info]));
    const record = this.records.get(opened.id)!;
    this.session = this.startSession(record, true, new BoardDoc(opened.state));
    this.store = new Store(record.id, this.session.board, record.view);
    this.activate(this.session);
    this.store.onViewChange((view) => {
      this.session.record.view = view;
      this.scheduleSave("view");
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") this.saveOnLeave();
    });
    window.addEventListener("pagehide", () => {
      this.session.awareness.setLocalState(null);
      this.saveOnLeave();
    });
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) this.session.awareness.setLocalState(this.presence(this.session.board));
    });
  }

  /** `starter` provides the first board when this browser has none yet. */
  static async load(starter: () => Promise<{ name: string; items: Item[] }>): Promise<Workspace> {
    const records = await loadBoards();
    const firstVisit = records.length === 0;
    if (firstVisit) {
      const { name, items } = await starter();
      const board = BoardDoc.fromItems(name, items);
      const record = withState(newInfo(board), board);
      board.destroy();
      await saveBoard(record);
      records.push(record);
    }
    return new Workspace(records, firstVisit);
  }

  get current(): BoardInfo {
    return this.session.record;
  }

  get list(): BoardInfo[] {
    return [...this.records.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Undefined while the open board is local only. */
  get status(): SyncStatus | undefined {
    return this.session.sync?.status;
  }

  get displayName(): string {
    return localStorage.getItem(DISPLAY_NAME_KEY) ?? "";
  }

  set displayName(name: string) {
    localStorage.setItem(DISPLAY_NAME_KEY, name);
    this.session.awareness.setLocalStateField("name", name);
  }

  get createToken(): string {
    return localStorage.getItem(CREATE_TOKEN_KEY) ?? "";
  }

  get shareLink(): string {
    const url = new URL(location.href);
    url.hash = `board=${this.current.id}`;
    return url.href;
  }

  has(id: string): boolean {
    return this.records.has(id);
  }

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  /**
   * Runs `listener` when the tab gets hidden or the page is left, right before the board is saved, e.g. to commit an
   * open text edit: a hidden tab may be unloaded by the browser without any further event.
   */
  beforeLeave(listener: () => void): void {
    this.leaveListeners.add(listener);
  }

  /** Runs `listener` whenever saving the open board in this browser fails, e.g. because storage is full. */
  onSaveError(listener: () => void): void {
    this.saveErrorListeners.add(listener);
  }

  /** Saves the open board now, merged with what other tabs saved, e.g. before reloading the page. Throws if saving fails. */
  async saveNow(): Promise<void> {
    this.unsaved = "state";
    if (!(await this.flush())) throw new Error("Saving the board failed");
  }

  setCursor(cursor: Point | undefined): void {
    this.session.awareness.setLocalStateField("cursor", cursor ?? null);
  }

  /** Opens a board with its saved state; a board another tab has deleted meanwhile leaves the list instead. */
  async open(id: string): Promise<void> {
    const record = this.records.get(id);
    if (!record || record.id === this.current.id) return;
    const stored = await loadBoard(id);
    if (!stored) {
      this.records.delete(id);
      return this.emit();
    }
    record.keys ??= stored.keys;
    await this.switchTo(this.startSession(record, true, new BoardDoc(stored.state)));
  }

  async create(name = "Untitled board", items: Item[] = []): Promise<void> {
    const board = BoardDoc.fromItems(name, items);
    const record = this.register(newInfo(board), board);
    await this.switchTo(this.startSession(record, true, board));
  }

  async remove(id: string): Promise<void> {
    this.records.delete(id);
    await deleteBoard(id);
    if (this.current.id !== id) return this.emit();
    this.unsaved = undefined;
    const next = [...this.records.values()].sort((a, b) => b.updatedAt - a.updatedAt)[0];
    if (next) await this.open(next.id);
    else await this.create();
  }

  /**
   * Uploads the open board to the relay, encrypted with a key derived from `password`.
   * `createToken` is only needed when the server restricts board creation. Throws `SyncError` on failure.
   */
  async share(password: string, createToken: string): Promise<void> {
    localStorage.setItem(CREATE_TOKEN_KEY, createToken);
    const session = this.session;
    session.record.keys = await deriveKeys(password, session.record.id);
    session.sync = this.connect(session, true);
    this.emit();
    try {
      await session.sync.ready;
    } catch (status) {
      session.sync.destroy();
      session.sync = undefined;
      session.record.keys = undefined;
      this.emit();
      throw new SyncError(status as SyncStatus);
    } finally {
      await this.save(session);
    }
  }

  /** Opens a board shared by someone else. Throws `JoinError` if the password is wrong or the board is unknown. */
  async join(id: string, password: string): Promise<void> {
    if (this.records.has(id)) return this.open(id);
    const board = new BoardDoc();
    const record: BoardInfo = { ...newInfo(board, id), keys: await deriveKeys(password, id) };
    const session = this.startSession(record, false, board);
    try {
      await session.sync!.ready;
    } catch (status) {
      this.endSession(session);
      throw new SyncError(status as SyncStatus);
    }
    record.name = board.name;
    this.register(record, board);
    await this.switchTo(session);
  }

  private startSession(record: BoardInfo, create: boolean, board: BoardDoc): Session {
    const awareness = new Awareness(board.doc);
    awareness.setLocalState(this.presence(board));
    const session: Session = { record, board, awareness, tabs: new TabSync(record.id, board.doc) };
    if (record.keys && syncAvailable()) session.sync = this.connect(session, create);
    return session;
  }

  /** This user's presence on `board` as others see it, without a cursor. */
  private presence(board: BoardDoc): AwarenessState {
    return { name: this.displayName, color: PEER_COLORS[board.doc.clientID % PEER_COLORS.length] };
  }

  private connect(session: Session, create: boolean): SyncClient {
    const { record, board, awareness } = session;
    return new SyncClient(record.id, board.doc, awareness, record.keys!, create ? this.createToken : undefined, () => {
      if (this.session === session) this.emit();
    });
  }

  private endSession(session: Session): void {
    session.sync?.destroy();
    session.tabs.destroy();
    session.awareness.destroy();
    session.board.destroy();
  }

  private async switchTo(session: Session): Promise<void> {
    await this.flush();
    const previous = this.session;
    this.session = session;
    this.store.open(session.record.id, session.board, session.record.view);
    this.activate(session);
    if (previous !== session) this.endSession(previous);
  }

  private activate(session: Session): void {
    localStorage.setItem(LAST_BOARD_KEY, session.record.id);
    session.board.doc.on("update", () => {
      if (this.session !== session) return;
      if (session.record.name !== session.board.name) {
        session.record.name = session.board.name;
        this.emit();
      }
      this.scheduleSave("state");
    });
    session.awareness.on("change", () => {
      if (this.session === session) this.store.setPeers(this.peersOf(session));
    });
    this.store.setPeers(this.peersOf(session));
    this.emit();
  }

  private peersOf({ awareness, board }: Session): Peer[] {
    const peers: Peer[] = [];
    for (const [id, state] of awareness.getStates() as Map<number, AwarenessState>) {
      const name = peerName(state.name);
      if (id === board.doc.clientID || !name) continue;
      peers.push({ id, name, color: isColor(state.color) ? state.color : PEER_COLORS[0], cursor: point(state.cursor) });
    }
    return peers;
  }

  private register(record: BoardInfo, board: BoardDoc): BoardInfo {
    this.records.set(record.id, record);
    saveBoard(withState(record, board)).catch((error: unknown) => this.saveFailed(error));
    return record;
  }

  private saveOnLeave(): void {
    for (const listener of this.leaveListeners) listener();
    void this.flush();
  }

  private scheduleSave(change: "view" | "state"): void {
    this.markUnsaved(change);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  private markUnsaved(change: "view" | "state"): void {
    if (this.unsaved !== "state") this.unsaved = change;
  }

  /** Saves what changed; on failure keeps it unsaved, so the next change retries, and reports it. False if it failed. */
  private async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    const change = this.unsaved;
    this.unsaved = undefined;
    if (!change || !this.records.has(this.session.record.id)) return true;
    try {
      await this.save(this.session, change === "view");
      return true;
    } catch (error) {
      this.markUnsaved(change);
      this.saveFailed(error);
      return false;
    }
  }

  private saveFailed(error: unknown): void {
    console.error("Tafel could not save the board", error);
    for (const listener of this.saveErrorListeners) listener();
  }

  /**
   * Saves the session's board merged with what is stored, so edits another tab saved meanwhile are kept, not
   * overwritten. Merged-in changes reach this tab's board (and the relay, if shared) like any other change.
   * With `viewOnly`, only the stored view changes: the board is neither encoded nor merged, which matters for big boards.
   */
  private save({ record, board }: Session, viewOnly = false): Promise<void> {
    return saveMerged(record.id, (stored) => {
      if (stored && viewOnly) return { ...stored, view: record.view };
      if (stored) {
        board.merge(stored.state);
        record.keys ??= stored.keys;
      }
      record.updatedAt = Date.now();
      return withState(record, board);
    });
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }
}
