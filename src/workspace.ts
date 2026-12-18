import { Awareness } from "y-protocols/awareness";
import { BoardDoc } from "./boardDoc";
import { deriveKeys, MIN_PASSWORD_LENGTH } from "./crypto";
import type { DraftRef } from "../shared/drafts";
import { deleteBoard, deleteUnchanged, loadBoard, loadBoards, saveBoard, saveMerged, type BoardInfo, type BoardRecord } from "./db";
import { chooseOpening, fetchDraft } from "./drafts";
import { duplicateItems, type KeptStickies } from "./duplicate";
import { Facilitation } from "./facilitation";
import { readBoard } from "./io";
import { newId, type Item, type Point } from "./model";
import { parseModeration } from "./moderation";
import { Listeners } from "./listeners";
import { isColor, peerName, point } from "./sanitize";
import { read, write } from "./storage";
import { Store, type Peer } from "./store";
import { SyncClient, syncAvailable, type SyncStatus } from "./sync";
import { TabSync } from "./tabSync";
import { parseGather } from "./gather";
import { SessionDoc } from "./sessionDoc";
import { VoterIds } from "./voterIds";
import { t } from "./i18n";

const LAST_BOARD_KEY = "tafel:last-board";
const DISPLAY_NAME_KEY = "tafel:display-name";
const CREATE_TOKEN_KEY = "tafel:create-token";
const SAVE_DELAY_MS = 400;
const PEER_COLORS = ["#e53935", "#8e24aa", "#3949ab", "#039be5", "#00897b", "#7cb342", "#fb8c00", "#6d4c41"];

type Session = {
  record: BoardInfo;
  board: BoardDoc;
  awareness: Awareness;
  tabs: TabSync;
  facilitation: Facilitation;
  sync?: SyncClient;
};
type AwarenessState = { name?: unknown; color?: unknown; cursor?: unknown; moderating?: unknown; timer?: unknown; gather?: unknown };

/** Thrown when sharing with a password shorter than `MIN_PASSWORD_LENGTH`; nothing was sent or changed. */
export class WeakPasswordError extends Error {
  constructor() {
    super(`A shared board needs a password of at least ${MIN_PASSWORD_LENGTH} characters`);
  }
}

const requireStrongPassword = (password: string): void => {
  if (password.length < MIN_PASSWORD_LENGTH) throw new WeakPasswordError();
};

export class SyncError extends Error {
  constructor(readonly status: SyncStatus) {
    super(`Sync failed: ${status}`);
  }
}

function newInfo(board: BoardDoc, id: string = newId()): BoardInfo {
  return { id, name: board.name, view: { x: 0, y: 0, zoom: 1 }, updatedAt: Date.now() };
}

const withState = (info: BoardInfo, board: BoardDoc): BoardRecord => ({ ...info, state: board.encode() });

/** Owns all boards in this browser, the open board's session, local persistence and sharing; running a session on a board is `Facilitation`. */
export class Workspace {
  readonly store: Store;
  /** True when this browser had no boards before this page load, so it starts on the board `load`'s `starter` made. */
  readonly firstVisit: boolean;
  /** Every board in this browser, without content: a board's content is read from storage when it opens. */
  private readonly records: Map<string, BoardInfo>;
  private readonly voterIds = new VoterIds();
  /** The board `load`'s `starter` made on this page load, and when it was saved: unchanged since, nobody worked on it. */
  private starter?: { id: string; updatedAt: number };
  private session: Session;
  /** What changed since the last save: only the view, or the board itself (which saves the view too). */
  private unsaved?: "view" | "state";
  private saveTimer?: ReturnType<typeof setTimeout>;
  private readonly changes = new Listeners();
  private readonly leaving = new Listeners();
  private readonly saveErrors = new Listeners();
  private readonly moderationChanges = new Listeners();
  private readonly settingsChanges = new Listeners();

  private constructor(records: BoardRecord[], firstVisit: boolean) {
    this.firstVisit = firstVisit;
    if (firstVisit) this.starter = { id: records[0].id, updatedAt: records[0].updatedAt };
    const lastId = read(LAST_BOARD_KEY);
    const opened = records.find((record) => record.id === lastId) ?? records[0];
    this.records = new Map(records.map(({ state: _state, ...info }) => [info.id, info]));
    const record = this.records.get(opened.id)!;
    this.session = this.startSession(record, new BoardDoc(opened.state));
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
      if (!e.persisted) return;
      const session = this.session;
      session.facilitation.restore();
      session.awareness.setLocalState(this.presence(session));
      session.facilitation.watchOwnTimer();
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
    return read(DISPLAY_NAME_KEY) ?? "";
  }

  set displayName(name: string) {
    write(DISPLAY_NAME_KEY, name);
    this.session.awareness.setLocalStateField("name", name);
  }

  get createToken(): string {
    return read(CREATE_TOKEN_KEY) ?? "";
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
    this.changes.add(listener);
  }

  /**
   * Runs `listener` when the tab gets hidden or the page is left, right before the board is saved, e.g. to commit an
   * open text edit: a hidden tab may be unloaded by the browser without any further event.
   */
  beforeLeave(listener: () => void): void {
    this.leaving.add(listener);
  }

  /** Runs `listener` whenever saving the open board in this browser fails, e.g. because storage is full. */
  onSaveError(listener: () => void): void {
    this.saveErrors.add(listener);
  }

  /** Saves the open board now, merged with what other tabs saved, e.g. before reloading the page. Throws if saving fails. */
  async saveNow(): Promise<void> {
    this.unsaved = "state";
    if (!(await this.flush())) throw new Error("Saving the board failed");
  }

  setCursor(cursor: Point | undefined): void {
    this.session.awareness.setLocalStateField("cursor", cursor ?? null);
  }

  /**
   * Moderation, timer, private writing, voting and session settings of the open board. Always present; the UI
   * offers them on shared boards only. Another board has another one, so do not keep it across `onChange`.
   */
  get facilitation(): Facilitation {
    return this.session.facilitation;
  }

  /** Runs `listener` when the open board's session settings change, also by opening another board. */
  onSettingsChange(listener: () => void): void {
    this.settingsChanges.add(listener);
  }

  get shared(): boolean {
    return this.session.record.keys !== undefined;
  }

  /** This browser's id in the open board's awareness. */
  get clientId(): number {
    return this.session.board.doc.clientID;
  }

  /** When the relay last stored a change to the open board, if it is shared and the relay said so. */
  get lastServerChange(): number | undefined {
    return this.session.sync?.lastChange;
  }

  onModerationChange(listener: () => void): void {
    this.moderationChanges.add(listener);
  }

  /** A random id for this browser's ballot in `round` on the open board. */
  voterId(round: string): string {
    return this.voterIds.of(this.current.id, round);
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
    await this.switchTo(this.startSession(record, new BoardDoc(stored.state)));
  }

  async create(name = t("Untitled board"), items: Item[] = []): Promise<void> {
    const board = BoardDoc.fromItems(name, items);
    const record = this.register(newInfo(board), board);
    await this.switchTo(this.startSession(record, board));
  }

  /**
   * Opens a local copy of the open board named "Copy of …", with the items `duplicateItems` keeps, the same view and
   * the session settings (start frame, hidden frames, layout lock, tools). Votes, a private writing phase, the undo
   * history and the sharing stay behind. What is concealed from this person stays behind too.
   */
  async duplicate(kept: KeptStickies): Promise<void> {
    const original = this.session;
    const items = duplicateItems(this.store.items, kept, this.store.concealed);
    const board = BoardDoc.fromItems(t("Copy of {name}", { name: original.board.name }), items);
    const { start, hidden, layoutLocked, tools } = original.facilitation.settings.settings;
    const settings = new SessionDoc(board);
    settings.setStart(start);
    for (const id of hidden) settings.setHidden(id, true);
    settings.setLayoutLocked(layoutLocked);
    settings.setTools(tools && [...tools]);
    settings.destroy();
    const record = this.register({ ...newInfo(board), view: { ...this.store.view } }, board);
    await this.switchTo(this.startSession(record, board));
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
   * `createToken` is only needed when the server restricts board creation. Throws `SyncError` on failure, and
   * `WeakPasswordError` for a password that is too short.
   */
  async share(password: string, createToken: string): Promise<void> {
    requireStrongPassword(password);
    write(CREATE_TOKEN_KEY, createToken);
    const session = this.session;
    session.record.keys = await deriveKeys(password, session.record.id);
    session.sync = this.connect(session, createToken);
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

  /**
   * Opens a board shared by someone else. Throws `SyncError` if the password is wrong or the board is unknown.
   * Someone who came for this board on their first visit keeps only it: the starter board they never touched goes.
   */
  async join(id: string, password: string): Promise<void> {
    if (this.records.has(id)) return this.open(id);
    const board = new BoardDoc();
    const record: BoardInfo = { ...newInfo(board, id), keys: await deriveKeys(password, id) };
    const session = this.startSession(record, board);
    try {
      await session.sync!.ready;
    } catch (status) {
      this.endSession(session);
      throw new SyncError(status as SyncStatus);
    }
    record.name = board.name;
    this.register(record, board);
    await this.switchTo(session);
    await this.dropUntouchedStarter();
  }

  /**
   * Opens the draft an AI assistant prepared as a board of this browser, or the board opened from it before while the
   * draft is the same or gone. A newer draft replaces a board nobody has worked on since; one that was changed or
   * shared is `kept` beside the new one. What other tabs did counts, so it looks at the stored boards.
   */
  async openDraft(ref: DraftRef): Promise<"created" | "kept" | "reopened" | "missing" | "unreachable"> {
    const draft = await fetchDraft(ref);
    await this.flush();
    const copies = (await loadBoards())
      .filter((board) => board.draft?.id === ref.id)
      .map(({ state: _state, ...info }) => ({ ...info, shared: info.keys !== undefined }));
    const opening = chooseOpening(copies, typeof draft === "string" ? undefined : draft.revision);
    if ("open" in opening) {
      const { shared: _shared, ...info } = copies.find(({ id }) => id === opening.open)!;
      if (!this.records.has(info.id)) this.records.set(info.id, info);
      await this.open(info.id);
      return "reopened";
    }
    if (typeof draft === "string") return draft;
    if ("expired" in opening) return "missing";
    const { name, items } = await readBoard(draft, draft.name);
    const board = BoardDoc.fromItems(name, items);
    const info = newInfo(board);
    const record = this.register({ ...info, draft: { id: ref.id, revision: draft.revision, openedAt: info.updatedAt } }, board);
    await this.switchTo(this.startSession(record, board));
    await this.dropUntouchedStarter();
    const replaced = copies.find(({ id }) => id === opening.replace);
    if (replaced && (await deleteUnchanged(replaced.id, replaced.updatedAt))) {
      this.records.delete(replaced.id);
      copies.splice(copies.indexOf(replaced), 1);
      this.emit();
    }
    return copies.length > 0 ? "kept" : "created";
  }

  /** Whether to say that the open board, opened from a draft, is only in this browser. */
  get draftNotice(): boolean {
    const { draft, keys } = this.current;
    return draft !== undefined && !draft.noticeClosed && !keys;
  }

  /** Remembers that the notice was closed, without counting as a change to the board. */
  async closeDraftNotice(): Promise<void> {
    const { record, board } = this.session;
    if (!record.draft) return;
    const draft = { ...record.draft, noticeClosed: true as const };
    record.draft = draft;
    this.emit();
    await saveMerged(record.id, (stored) => (stored ? { ...stored, draft } : withState(record, board)));
  }

  private async dropUntouchedStarter(): Promise<void> {
    const starter = this.starter;
    this.starter = undefined;
    const record = starter && this.records.get(starter.id);
    if (!starter || !record || record.keys || record.updatedAt !== starter.updatedAt) return;
    this.records.delete(starter.id);
    await deleteBoard(starter.id);
    this.emit();
  }

  /**
   * Shares the open shared board again under a new link and password, so the old ones stop working: asks the relay
   * to delete the old board for everyone, copies the board under a new id and shares the copy. `oldDeleted` is false
   * when the relay did not delete (an older relay, or no connection): the old link then works until it expires.
   * A moderator stays one on the copy. If sharing the copy fails, it stays open as a local board, the old record
   * stays too, and the error is thrown.
   */
  async reshare(password: string, createToken: string): Promise<{ oldDeleted: boolean }> {
    const old = this.session;
    if (!old.sync) throw new Error("Only a shared board can be shared again");
    requireStrongPassword(password);
    const oldDeleted = await old.sync.deleteBoard();
    const board = new BoardDoc(old.board.encode());
    const settings = new SessionDoc(board);
    settings.endWriting();
    settings.destroy();
    const { view, draft } = old.record;
    const record = this.register({ ...newInfo(board), view, ...(draft ? { draft } : {}) }, board);
    await this.switchTo(this.startSession(record, board));
    if (old.facilitation.moderation.moderating) this.facilitation.setModerating(true);
    await this.share(password, createToken);
    this.records.delete(old.record.id);
    await deleteBoard(old.record.id);
    this.emit();
    return { oldDeleted };
  }

  private startSession(record: BoardInfo, board: BoardDoc): Session {
    const awareness = new Awareness(board.doc);
    const ifOpen = (then: () => void): void => {
      if (this.session === session) then();
    };
    const facilitation = new Facilitation(record.id, board, awareness, {
      shared: () => record.keys !== undefined,
      holdChanged: () => session.sync?.holdChanged(),
      moderationChanged: () => ifOpen(() => this.emitModeration()),
      writingLapsed: () => ifOpen(() => this.settingsChanges.emit()),
    });
    const session: Session = { record, board, awareness, tabs: new TabSync(record.id, board.doc), facilitation };
    awareness.setLocalState(this.presence(session));
    if (record.keys && syncAvailable()) session.sync = this.connect(session);
    return session;
  }

  /** This user's presence on the session's board as others see it, without a cursor. */
  private presence({ board, facilitation }: Session): AwarenessState {
    const { moderating, timer } = facilitation.moderation;
    return { name: this.displayName, color: PEER_COLORS[board.doc.clientID % PEER_COLORS.length], moderating, timer: timer ?? null };
  }

  /**
   * Tells the store which frames are hidden and whether that binds this person. The choice of tools binds only
   * while a moderator is on the board, so nobody is left without tools once the last one has gone.
   */
  private syncStoreSession(): void {
    const { facilitation } = this.session;
    facilitation.watchWriting();
    const { hidden, layoutLocked, tools } = facilitation.settings.settings;
    const moderated = this.store.peers.some((peer) => peer.moderating);
    this.store.setSession(hidden, facilitation.guided, layoutLocked, moderated ? tools : undefined);
  }

  private emitModeration(): void {
    this.syncStoreSession();
    this.moderationChanges.emit();
  }

  /** Connects to the relay; with a `createToken`, also creates the board there (see `SyncClient`). */
  private connect(session: Session, createToken?: string): SyncClient {
    const { record, board, awareness } = session;
    return new SyncClient(
      record.id,
      board.doc,
      awareness,
      record.keys!,
      createToken,
      () => {
        if (this.session === session) this.emit();
      },
      () => session.facilitation.holding,
    );
  }

  private endSession(session: Session): void {
    session.facilitation.destroy();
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
    if (previous !== session) {
      this.endSession(previous);
      previous.facilitation.forget();
    }
    this.emitModeration();
  }

  private activate(session: Session): void {
    write(LAST_BOARD_KEY, session.record.id);
    session.board.doc.on("update", () => {
      if (this.session !== session) return;
      if (session.record.name !== session.board.name) {
        session.record.name = session.board.name;
        this.emit();
      }
      this.scheduleSave("state");
    });
    session.awareness.on("change", () => {
      if (this.session !== session) return;
      this.store.setPeers(this.peersOf(session));
      session.facilitation.watchOwnTimer();
      this.emitModeration();
    });
    session.facilitation.settings.onChange(() => {
      if (this.session !== session) return;
      this.syncStoreSession();
      this.settingsChanges.emit();
    });
    this.store.setPeers(this.peersOf(session));
    session.facilitation.watchOwnTimer();
    this.syncStoreSession();
    this.settingsChanges.emit();
    this.emit();
  }

  private peersOf({ awareness, board }: Session): Peer[] {
    const peers: Peer[] = [];
    for (const [id, state] of awareness.getStates() as Map<number, AwarenessState>) {
      const name = peerName(state.name);
      if (id === board.doc.clientID || !name) continue;
      const { moderating, timer } = parseModeration(state);
      peers.push({ id, name, color: isColor(state.color) ? state.color : PEER_COLORS[0], cursor: point(state.cursor), moderating, timer, gather: parseGather(state.gather) });
    }
    return peers;
  }

  private register(record: BoardInfo, board: BoardDoc): BoardInfo {
    this.records.set(record.id, record);
    saveBoard(withState(record, board)).catch((error: unknown) => this.saveFailed(error));
    return record;
  }

  private saveOnLeave(): void {
    this.leaving.emit();
    void this.flush();
  }

  private scheduleSave(change: "view" | "state"): void {
    this.markUnsaved(change);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
  }

  private markUnsaved(change: "view" | "state"): void {
    if (this.unsaved !== "state") this.unsaved = change;
  }

  /** Saves what changed; on failure keeps it unsaved, so the next change retries, and reports it. False if it failed. */
  private async flush(): Promise<boolean> {
    clearTimeout(this.saveTimer);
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
    this.saveErrors.emit();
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
    this.syncStoreSession();
    this.changes.emit();
  }
}
