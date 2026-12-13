import { Awareness } from "y-protocols/awareness";
import { BoardDoc } from "./boardDoc";
import { deriveKeys, MIN_PASSWORD_LENGTH } from "./crypto";
import { deleteBoard, loadBoard, loadBoards, saveBoard, saveMerged, type BoardInfo, type BoardRecord } from "./db";
import { newId, type Box, type Item, type Point } from "./model";
import {
  END_SIGNAL_MS,
  TOMBSTONE_MS,
  currentTimer,
  isVisible,
  parseModeration,
  peerTimer,
  restoreModeration,
  shouldDropOwn,
  type ModerationPresence,
  type OwnedTimer,
  type TimerState,
} from "./moderation";
import { Listeners } from "./listeners";
import { isColor, peerName, point } from "./sanitize";
import { read, removeAll, write } from "./storage";
import { Store, type Peer } from "./store";
import { SyncClient, syncAvailable, type SyncStatus } from "./sync";
import { TabSync } from "./tabSync";
import { GATHER_TTL_MS, newGather, parseGather } from "./gather";
import { isGuided } from "./session";
import { MAX_WRITING_MS, activePhase, isHolding, type WritingPhase } from "./writing";
import { SessionDoc } from "./sessionDoc";
import { Voting } from "./votingDoc";

const LAST_BOARD_KEY = "tafel:last-board";
const DISPLAY_NAME_KEY = "tafel:display-name";
const CREATE_TOKEN_KEY = "tafel:create-token";
const MODERATION_KEY_PREFIX = "tafel:moderation:";
const VOTER_KEY_PREFIX = "tafel:voter:";
export const MAX_CLOCK_SKEW_MS = 60_000;
const SAVE_DELAY_MS = 400;
const PEER_COLORS = ["#e53935", "#8e24aa", "#3949ab", "#039be5", "#00897b", "#7cb342", "#fb8c00", "#6d4c41"];

type Session = {
  record: BoardInfo;
  board: BoardDoc;
  awareness: Awareness;
  tabs: TabSync;
  voting: Voting;
  settings: SessionDoc;
  moderation: ModerationPresence;
  ownTimerExpiry?: ReturnType<typeof setTimeout>;
  gatherExpiry?: ReturnType<typeof setTimeout>;
  /** Fires when a writing phase can hold nobody any longer. */
  writingRelease?: ReturnType<typeof setTimeout>;
  /** Fires when this moderator's timer runs out during a writing phase. */
  writingEnd?: ReturnType<typeof setTimeout>;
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

/** Owns all boards in this browser, the open board's session, local persistence and sharing. */
export class Workspace {
  readonly store: Store;
  /** True when this browser had no boards before this page load, so it starts on the board `load`'s `starter` made. */
  readonly firstVisit: boolean;
  /** Every board in this browser, without content: a board's content is read from storage when it opens. */
  private readonly records: Map<string, BoardInfo>;
  /** Voter ids handed out on this page, so a browser that cannot store them still votes under one id per round. */
  private readonly voterIds = new Map<string, string>();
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
      session.moderation = this.storedModeration(session.record.id);
      session.awareness.setLocalState(this.presence(session.board, session.moderation));
      this.scheduleOwnTimerExpiry(session);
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

  /** Always present for the open board; the UI offers it on shared boards only. */
  get voting(): Voting {
    return this.session.voting;
  }

  /** What moderators have set for the open board; it only binds people who are `guided`. */
  get settings(): SessionDoc {
    return this.session.settings;
  }

  /** Runs `listener` when the open board's session settings change, also by opening another board. */
  onSettingsChange(listener: () => void): void {
    this.settingsChanges.add(listener);
  }

  get shared(): boolean {
    return this.session.record.keys !== undefined;
  }

  /** On a shared board without moderating: session settings apply to this person. */
  get guided(): boolean {
    return isGuided(this.shared, this.session.moderation.moderating);
  }

  /** This browser's id in the open board's awareness. */
  get clientId(): number {
    return this.session.board.doc.clientID;
  }

  /** This participant's own moderation state on the open board. */
  get moderation(): ModerationPresence {
    return this.session.moderation;
  }

  /** The timer everyone follows, from moderating participants only; undefined when none is visible. */
  get timer(): OwnedTimer | undefined {
    const current = this.currentOf(this.session);
    return current && isVisible(current.timer, Date.now()) ? current : undefined;
  }

  /** Turning moderation off clears the own timer. */
  setModerating(on: boolean): void {
    this.updateModeration(this.session, on ? { moderating: true, timer: this.session.moderation.timer } : { moderating: false });
  }

  /** Only a moderating participant has a timer. */
  setTimer(timer: TimerState | undefined): void {
    const { moderation } = this.session;
    if (!moderation.moderating) return;
    this.updateModeration(this.session, timer ? { moderating: true, timer } : { moderating: true });
  }

  /** When the relay last stored a change to the open board, if it is shared and the relay said so. */
  get lastServerChange(): number | undefined {
    return this.session.sync?.lastChange;
  }

  /** The private writing phase of the open board, while it can still hold anyone's changes. */
  get writing(): WritingPhase | undefined {
    return activePhase(this.session.settings.settings.writing, Date.now());
  }

  /**
   * Starts a private writing phase: until it ends, the browsers of guided people keep their board changes to
   * themselves. Only while moderating a shared board, and not during a voting round, whose ballots would be kept too.
   */
  startWriting(frame: string | undefined): void {
    const session = this.session;
    if (!this.shared || !session.moderation.moderating || session.voting.round) return;
    session.settings.startWriting(frame, Date.now());
  }

  /** Ends the phase, so everyone's kept changes go out; only while moderating. */
  endWriting(): void {
    if (this.session.moderation.moderating) this.session.settings.endWriting();
  }

  /** Asks everyone else on the open board to look at `box` (board coordinates); only while moderating. */
  gather(box: Box): void {
    const session = this.session;
    if (!session.moderation.moderating) return;
    clearTimeout(session.gatherExpiry);
    session.awareness.setLocalStateField("gather", newGather(box, Date.now()));
    session.gatherExpiry = setTimeout(() => session.awareness.setLocalStateField("gather", null), GATHER_TTL_MS);
  }

  onModerationChange(listener: () => void): void {
    this.moderationChanges.add(listener);
  }

  /** A random id for this browser's ballot in `round`; ids of this board's other rounds are forgotten. */
  voterId(round: string): string {
    const prefix = VOTER_KEY_PREFIX + this.current.id + ":";
    const key = prefix + round;
    const existing = this.voterIds.get(key) ?? read(key);
    if (existing) return existing;
    removeAll(prefix);
    const id = newId();
    write(key, id);
    this.voterIds.set(key, id);
    return id;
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

  async create(name = "Untitled board", items: Item[] = []): Promise<void> {
    const board = BoardDoc.fromItems(name, items);
    const record = this.register(newInfo(board), board);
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
    const record = this.register({ ...newInfo(board), view: old.record.view }, board);
    await this.switchTo(this.startSession(record, board));
    if (old.moderation.moderating) this.setModerating(true);
    await this.share(password, createToken);
    this.records.delete(old.record.id);
    await deleteBoard(old.record.id);
    this.emit();
    return { oldDeleted };
  }

  private startSession(record: BoardInfo, board: BoardDoc): Session {
    const awareness = new Awareness(board.doc);
    const moderation = this.storedModeration(record.id);
    awareness.setLocalState(this.presence(board, moderation));
    const session: Session = {
      record,
      board,
      awareness,
      tabs: new TabSync(record.id, board.doc),
      voting: new Voting(board),
      settings: new SessionDoc(board),
      moderation,
    };
    if (record.keys && syncAvailable()) session.sync = this.connect(session);
    return session;
  }

  /** This user's presence on `board` as others see it, without a cursor. */
  private presence(board: BoardDoc, moderation: ModerationPresence): AwarenessState {
    return {
      name: this.displayName,
      color: PEER_COLORS[board.doc.clientID % PEER_COLORS.length],
      moderating: moderation.moderating,
      timer: moderation.timer ?? null,
    };
  }

  private storedModeration(boardId: string): ModerationPresence {
    const raw = read(MODERATION_KEY_PREFIX + boardId, "session") ?? null;
    return restoreModeration(raw, Date.now());
  }

  /** Applies and stores own moderation; if storage is unavailable, it is just not restored after a reload. */
  private updateModeration(session: Session, moderation: ModerationPresence): void {
    session.moderation = moderation;
    write(MODERATION_KEY_PREFIX + session.record.id, JSON.stringify(moderation), "session");
    session.awareness.setLocalStateField("moderating", moderation.moderating);
    session.awareness.setLocalStateField("timer", moderation.timer ?? null);
    if (!moderation.moderating) session.awareness.setLocalStateField("gather", null);
    this.scheduleOwnTimerExpiry(session);
    if (this.session === session) this.emitModeration();
  }

  /** Timers of this browser and of moderating peers, ignoring peers whose clocks run far ahead. */
  private currentOf({ awareness, board, moderation }: Session): OwnedTimer | undefined {
    const timers: OwnedTimer[] = [];
    const own = board.doc.clientID;
    const latest = Date.now() + MAX_CLOCK_SKEW_MS;
    if (moderation.moderating && moderation.timer) timers.push({ clientId: own, timer: moderation.timer });
    for (const [id, state] of awareness.getStates() as Map<number, AwarenessState>) {
      if (id === own) continue;
      const timer = peerTimer(state, latest);
      if (timer) timers.push({ clientId: id, timer });
    }
    return currentTimer(timers);
  }

  /** Drops the own timer at once when another one took over, else lets it expire after its tombstone or end signal. */
  private scheduleOwnTimerExpiry(session: Session): void {
    clearTimeout(session.ownTimerExpiry);
    session.ownTimerExpiry = undefined;
    const own = session.moderation.timer;
    if (!own) return;
    const current = this.currentOf(session);
    if (current && shouldDropOwn({ clientId: session.board.doc.clientID, timer: own }, current)) {
      return this.updateModeration(session, { moderating: session.moderation.moderating });
    }
    let expiresAt: number;
    if (own.state === "stopped") expiresAt = own.changedAt + TOMBSTONE_MS;
    else if (own.state === "running") expiresAt = own.endsAt + END_SIGNAL_MS;
    else return;
    session.ownTimerExpiry = setTimeout(
      () => {
        if (session.moderation.timer?.id === own.id) this.updateModeration(session, { moderating: session.moderation.moderating });
      },
      Math.max(0, expiresAt - Date.now()),
    );
  }

  private holds(session: Session): boolean {
    return isHolding(session.settings.settings.writing, isGuided(session.record.keys !== undefined, session.moderation.moderating), Date.now());
  }

  /**
   * Keeps the connection's hold in step with the writing phase and with whether this person is guided, lets the
   * phase lapse after `MAX_WRITING_MS`, and ends it when this moderator's running timer reaches zero.
   */
  private syncWriting(session: Session): void {
    session.sync?.holdChanged();
    clearTimeout(session.writingRelease);
    clearTimeout(session.writingEnd);
    session.writingRelease = session.writingEnd = undefined;
    const phase = session.settings.settings.writing;
    const now = Date.now();
    if (!phase || !activePhase(phase, now)) return;
    session.writingRelease = setTimeout(() => {
      session.sync?.holdChanged();
      if (this.session === session) this.settingsChanges.emit();
    }, phase.startedAt + MAX_WRITING_MS - now);
    const timer = session.moderation.timer;
    if (!session.moderation.moderating || timer?.state !== "running") return;
    session.writingEnd = setTimeout(() => {
      const current = session.moderation;
      if (current.moderating && current.timer?.id === timer.id && session.settings.settings.writing?.id === phase.id) session.settings.endWriting();
    }, Math.max(0, timer.endsAt - now));
  }

  /** Tells the store which frames are hidden and whether that binds this person. */
  private syncStoreSession(): void {
    this.syncWriting(this.session);
    const { hidden, layoutLocked, tools } = this.session.settings.settings;
    this.store.setSession(hidden, this.guided, layoutLocked, tools);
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
      () => this.holds(session),
    );
  }

  private endSession(session: Session): void {
    clearTimeout(session.ownTimerExpiry);
    clearTimeout(session.gatherExpiry);
    clearTimeout(session.writingRelease);
    clearTimeout(session.writingEnd);
    session.voting.destroy();
    session.settings.destroy();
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
      write(MODERATION_KEY_PREFIX + previous.record.id, undefined, "session");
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
      this.scheduleOwnTimerExpiry(session);
      this.emitModeration();
    });
    session.settings.onChange(() => {
      if (this.session !== session) return;
      this.syncStoreSession();
      this.settingsChanges.emit();
    });
    this.store.setPeers(this.peersOf(session));
    this.scheduleOwnTimerExpiry(session);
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
