import { Awareness } from "y-protocols/awareness";
import { BoardDoc } from "./boardDoc";
import { deriveKeys, MIN_PASSWORD_LENGTH, type BoardKeys } from "../sharing/crypto";
import type { DraftRef } from "../../shared/drafts";
import { deleteBoard, deleteUnchanged, listBoards, loadBoard, saveBoard, saveMerged, type BoardInfo, type BoardRecord } from "./db";
import { chooseOpening, fetchDraft } from "./drafts";
import { duplicateItems, type KeptStickies } from "./duplicate";
import { Facilitation } from "../session/facilitation";
import { readBoard } from "./io";
import { newId, type Item, type Point } from "./model";
import { parseModeration } from "../session/moderation";
import { forgetLastChanges, keepLastChanges, lastChanges, mergeLastChanges } from "./lastChanges";
import { byLastOpened, forgetOpened, rememberOpened } from "./lastOpened";
import { Listeners } from "../listeners";
import { isColor, peerName, point } from "./sanitize";
import { read, write } from "../storage";
import { Store, type Peer } from "./store";
import { SyncClient, syncAvailable, type SyncStatus } from "../sharing/sync";
import { DeletionNotices, TabSync } from "./tabSync";
import { parseGather } from "../session/gather";
import { SessionDoc } from "../session/sessionDoc";
import { VoterIds } from "../session/voterIds";
import { t } from "../i18n";

const LAST_BOARD_KEY = "tafel:last-board";
const DISPLAY_NAME_KEY = "tafel:display-name";
const CREATE_TOKEN_KEY = "tafel:create-token";
const SAVE_DELAY_MS = 400;
/** The longest a change of the board waits for a pause; short enough to lose little in a crash, long enough for boards that are slow to store. */
const MAX_SAVE_WAIT_MS = 5000;
const PEER_COLORS = ["#e53935", "#8e24aa", "#3949ab", "#039be5", "#00897b", "#7cb342", "#fb8c00", "#6d4c41"];

type Session = {
  record: BoardInfo;
  board: BoardDoc;
  awareness: Awareness;
  tabs: TabSync;
  facilitation: Facilitation;
  /** The board's one connection: there while its record has keys (where the page can sync), or while `share` waits for the relay. */
  sync?: SyncClient;
  /** The latest `share` of this session; an earlier one that finds another here has been replaced. */
  sharing?: symbol;
  /** What changed since the last save: only the view, or the board itself (which saves the view too). */
  unsaved?: "view" | "state";
  /** What the save under way stores; it counts as stored only once that save is done. */
  saving?: "view" | "state";
  /** The board's state vector when it was last stored. */
  stored: Uint8Array;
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

/**
 * Thrown when a board could not be stored in this browser, or when the person chose to stay on a board whose changes
 * could not be. `onSaveError` listeners have heard of the failure by then, so there is nothing more to report.
 */
export class SaveError extends Error {
  constructor() {
    super("The board could not be saved in this browser");
  }
}

/** Whether `action` went through; false when it ended in a `SaveError`, which needs no message of its own. */
export async function completed(action: Promise<unknown>): Promise<boolean> {
  try {
    await action;
    return true;
  } catch (error) {
    if (error instanceof SaveError) return false;
    throw error;
  }
}

/** A `SaveError` for boards this browser did not let Tafel read; `onReadError` listeners have heard of it. */
export class ReadError extends SaveError {}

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
  /** Passwords of shares the relay has not confirmed, by board id, kept in this page only (see `unconfirmedPassword`). */
  private readonly unconfirmed = new Map<string, string>();
  /** The board `load`'s `starter` made on this page load, and when it was saved: unchanged since, nobody worked on it. */
  private starter?: { id: string; updatedAt: number };
  private session: Session;
  /** The saves under way, one after the other, so leaving a board waits for all of them. Never rejects. */
  private saving: Promise<unknown> = Promise.resolve();
  /** Asked when the open board, called `name`, cannot be saved and is about to be left: whether to lose its changes. */
  private mayLoseChanges: (name: string) => boolean | Promise<boolean> = () => false;
  private saveTimer?: ReturnType<typeof setTimeout>;
  /** When the open board is saved at the latest, even if it goes on changing; panning and zooming alone set no limit. */
  private saveBy?: number;
  private readonly changes = new Listeners();
  private readonly leaving = new Listeners();
  private readonly saveErrors = new Listeners();
  private readonly readErrors = new Listeners();
  private readonly deletedElsewhere = new Listeners<[name: string]>();
  private readonly deletions = new DeletionNotices<BoardInfo>((id, replacement) => {
    this.removeLikeOtherTab(id, replacement).catch((error: unknown) => console.error("Tafel could not close a board deleted in another tab", error));
  });
  private readonly moderationChanges = new Listeners();
  private readonly settingsChanges = new Listeners();

  private constructor(boards: BoardInfo[], opened: BoardRecord, firstVisit: boolean) {
    this.firstVisit = firstVisit;
    if (firstVisit) this.starter = { id: opened.id, updatedAt: opened.updatedAt };
    this.records = new Map(boards.map((info) => [info.id, info]));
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

  /**
   * Opens the board that was open last, else the first. `starter` provides the first board when this browser has none
   * yet. Of the other boards only what `BoardInfo` holds is kept; their content is read when they open.
   */
  static async load(starter: () => Promise<{ name: string; items: Item[] }>): Promise<Workspace> {
    const { boards, opened } = await listBoards(read(LAST_BOARD_KEY));
    if (opened) return new Workspace(boards, opened, false);
    const { name, items } = await starter();
    const board = BoardDoc.fromItems(name, items);
    const info = newInfo(board);
    const record = withState(info, board);
    board.destroy();
    await saveBoard(record);
    return new Workspace([info], record, true);
  }

  get current(): BoardInfo {
    return this.session.record;
  }

  /** Every board in this browser, the one opened last first. */
  get list(): BoardInfo[] {
    return byLastOpened(this.records.values());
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

  /** Runs `listener` whenever this browser does not let Tafel read a stored board. */
  onReadError(listener: () => void): void {
    this.readErrors.add(listener);
  }

  /** Runs `listener` with the open board's name when it made way because the person deleted it in another tab. */
  onDeletedElsewhere(listener: (name: string) => void): void {
    this.deletedElsewhere.add(listener);
  }

  /**
   * `ask` decides, e.g. by asking the person, whether to leave a board whose latest changes could not be saved and so
   * lose them. Without it nobody leaves such a board.
   */
  confirmLeaving(ask: (name: string) => boolean | Promise<boolean>): void {
    this.mayLoseChanges = ask;
  }

  /** Saves the open board now, merged with what other tabs saved, e.g. before reloading the page. Throws if saving fails. */
  async saveNow(): Promise<void> {
    this.session.unsaved = "state";
    if (!(await this.flush())) throw new SaveError();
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

  /**
   * Opens a board with its saved state; a board another tab has deleted meanwhile leaves the list instead. Like
   * everything that opens a board, it throws `SaveError` and stays when the open board cannot be saved (see `leave`),
   * and `ReadError` when the board cannot be read.
   */
  async open(id: string): Promise<void> {
    const record = this.records.get(id);
    if (!record || record.id === this.current.id) return;
    const stored = await this.read(loadBoard(id));
    if (!stored) {
      this.unlist(id);
      return this.emit();
    }
    record.keys ??= stored.keys;
    await this.switchTo(this.startSession(record, new BoardDoc(stored.state)));
  }

  async create(name = t("Untitled board"), items: Item[] = []): Promise<void> {
    const board = BoardDoc.fromItems(name, items);
    await this.openNew(newInfo(board), board);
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
    await this.openNew({ ...newInfo(board), view: { ...this.store.view } }, board);
  }

  /**
   * Deletes a board from this browser. The open board makes way for the one changed last, or for a new empty board
   * when it was the only one. Throws `SaveError` and leaves everything as it was when storage fails. The other tabs
   * of this browser do the same (`removeLikeOtherTab`): a tab left showing the board would store it again.
   */
  async remove(id: string): Promise<void> {
    if (!this.records.has(id)) return;
    this.deletions.announce(id, await this.discard(id));
  }

  /**
   * Follows a deletion in another tab. `replacement` is the empty board that tab stored in place of its only board,
   * to open here too. The board is deleted again here, since a save of this tab may have stored it back meanwhile,
   * and what was not saved of it goes with it. A text being edited is committed first (`beforeLeave`), so the
   * editor is not left on a board that is gone.
   */
  private async removeLikeOtherTab(id: string, replacement: BoardInfo | undefined): Promise<void> {
    if (replacement && !this.records.has(replacement.id)) this.records.set(replacement.id, replacement);
    const record = this.records.get(id);
    if (!record) return this.emit();
    const open = this.current.id === id;
    if (open) this.leaving.emit();
    if ((await completed(this.discard(id))) && open) this.deletedElsewhere.emit(record.name);
  }

  /** Drops a board that is no longer stored, and what this browser remembers about it. */
  private unlist(id: string): void {
    this.records.delete(id);
    forgetOpened(id);
    forgetLastChanges(id);
  }

  /** Deletes a board as `remove` describes; returns the new empty board's info when it stored one in its place. */
  private async discard(id: string): Promise<BoardInfo | undefined> {
    const record = this.records.get(id);
    if (!record) return undefined;
    if (this.current.id !== id) {
      await this.reported(deleteBoard(id));
      this.unlist(id);
      this.emit();
      return undefined;
    }
    const leaving = this.session;
    const next = await this.successor(id);
    this.records.delete(id);
    await this.saving;
    try {
      await this.reported(deleteBoard(id, next.fresh ? withState(next.record, next.board) : undefined));
    } catch (error) {
      this.records.set(id, record);
      next.board.destroy();
      throw error;
    }
    this.unlist(id);
    leaving.unsaved = undefined;
    this.records.set(next.record.id, next.record);
    await this.switchTo(this.startSession(next.record, next.board));
    return next.fresh ? { ...next.record } : undefined;
  }

  /** The board to open in place of the board `id`: the stored one changed last, else a `fresh` empty one, not stored yet. */
  private async successor(id: string): Promise<{ record: BoardInfo; board: BoardDoc; fresh: boolean }> {
    const others = [...this.records.values()].filter((record) => record.id !== id).sort((a, b) => b.updatedAt - a.updatedAt);
    for (const record of others) {
      const stored = await this.read(loadBoard(record.id));
      if (!stored) {
        this.unlist(record.id);
        continue;
      }
      record.keys ??= stored.keys;
      return { record, board: new BoardDoc(stored.state), fresh: false };
    }
    const board = BoardDoc.fromItems(t("Untitled board"), []);
    return { record: newInfo(board), board, fresh: true };
  }

  /**
   * Uploads the open board to the relay, encrypted with a key derived from `password`.
   * `createToken` is only needed when the server restricts board creation. Throws `SyncError` on failure, and
   * `WeakPasswordError` for a password that is too short. False when the board is shared but this browser could not
   * store that: it stays shared in this tab and unsaved, and a reload before the next save opens it as a local board.
   * The keys join the board's record only once the relay has let this browser in, so no save, also not one that runs
   * while the relay is still answering, can store keys of a share that fails. A share started while another one waits
   * for the relay replaces it, and so do keys another tab stored meanwhile; the replaced one throws `SyncError`, as
   * does one whose board is left, and touches nothing any more.
   */
  async share(password: string, createToken: string): Promise<boolean> {
    requireStrongPassword(password);
    write(CREATE_TOKEN_KEY, createToken);
    const session = this.session;
    const { id } = session.record;
    if (session.record.keys) throw new Error("A shared board can only be shared again");
    const sharing = (session.sharing = Symbol("sharing"));
    this.unconfirmed.set(id, password);
    session.sync?.destroy();
    session.sync = undefined;
    const keys = await deriveKeys(password, id);
    if (session !== this.session || session.sharing !== sharing || session.record.keys) throw new SyncError("offline");
    const sync = this.connect(session, keys, createToken);
    session.sync = sync;
    this.emit();
    let refused: SyncError | undefined;
    try {
      await sync.ready;
      session.record.keys = keys;
      this.unconfirmed.delete(id);
      this.emit();
    } catch (status) {
      if (session !== this.session || session.sync !== sync) throw new SyncError(status as SyncStatus);
      sync.destroy();
      session.sync = undefined;
      this.emit();
      refused = new SyncError(status as SyncStatus);
    }
    this.markUnsaved(session, "state");
    const stored = await this.flush(session);
    if (refused) throw refused;
    return stored;
  }

  /**
   * The password of a share of the open board that the relay has not confirmed. It may have stored the board before the
   * connection broke, and then accepts no other password for that id, so another try should use the same one.
   */
  get unconfirmedPassword(): string | undefined {
    return this.unconfirmed.get(this.current.id);
  }

  /** Connects the open board with the `keys` another tab stored when it shared the board, in place of a share of this tab. */
  private connectShared(session: Session, keys: BoardKeys): void {
    this.unconfirmed.delete(session.record.id);
    if (session !== this.session || !syncAvailable()) return;
    session.sync?.destroy();
    session.sync = this.connect(session, keys);
    this.emit();
  }

  /**
   * Opens a board shared by someone else. Throws `SyncError` if the password is wrong or the board is unknown.
   * Someone who came for this board on their first visit keeps only it: the starter board they never touched goes.
   * `signal` calls it off, which rejects with the signal's reason, until the board is being stored in this browser.
   */
  async join(id: string, password: string, signal?: AbortSignal): Promise<void> {
    if (this.records.has(id)) return this.open(id);
    const board = new BoardDoc();
    const record: BoardInfo = { ...newInfo(board, id), keys: await deriveKeys(password, id) };
    signal?.throwIfAborted();
    const session = this.startSession(record, board);
    const calledOff = new Promise<never>((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true }));
    try {
      await Promise.race([session.sync!.ready, calledOff]);
    } catch (status) {
      this.endSession(session);
      signal?.throwIfAborted();
      throw new SyncError(status as SyncStatus);
    }
    record.name = board.name;
    let lossAccepted: boolean;
    try {
      lossAccepted = await this.register(record, board, signal);
    } catch (error) {
      this.endSession(session);
      throw error;
    }
    await this.switchTo(session, lossAccepted);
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
    const copies = (await this.read(listBoards())).boards
      .filter((board) => board.draft?.id === ref.id)
      .map((info) => ({ ...info, shared: info.keys !== undefined }));
    for (const { shared: _shared, ...info } of copies) {
      if (!this.records.has(info.id)) this.records.set(info.id, info);
    }
    const opening = chooseOpening(copies, typeof draft === "string" ? undefined : draft.revision);
    if ("open" in opening) {
      await this.open(opening.open);
      return "reopened";
    }
    if (typeof draft === "string") return draft;
    if ("expired" in opening) return "missing";
    const { name, items } = await readBoard(draft, draft.name);
    const board = BoardDoc.fromItems(name, items);
    const info = newInfo(board);
    await this.openNew({ ...info, draft: { id: ref.id, revision: draft.revision, openedAt: info.updatedAt } }, board);
    await this.dropUntouchedStarter();
    const replaced = copies.find(({ id }) => id === opening.replace);
    if (replaced && lastChanges(replaced.id) === undefined && (await this.reported(deleteUnchanged(replaced.id, replaced.updatedAt)).catch(() => false))) {
      this.records.delete(replaced.id);
      forgetOpened(replaced.id);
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
    await this.reported(saveMerged(record.id, (stored) => (stored ? { ...stored, draft } : withState(record, board)))).catch(() => undefined);
  }

  private async dropUntouchedStarter(): Promise<void> {
    const starter = this.starter;
    this.starter = undefined;
    const record = starter && this.records.get(starter.id);
    if (!starter || !record || record.keys || record.updatedAt !== starter.updatedAt) return;
    if (!(await completed(this.reported(deleteBoard(starter.id))))) return;
    this.unlist(starter.id);
    this.emit();
  }

  /**
   * Shares the open shared board again under a new link and password, so the old ones stop working: copies the
   * board under a new id, shares the copy, and only then asks the relay to delete the old board for everyone; what
   * others changed on the old board meanwhile is taken into the copy. `oldDeleted` is false unless the relay
   * confirms deletion: the old link may still work. A moderator stays one on
   * the copy. If sharing the copy fails, it stays open as a local board, the old board stays on the relay and its
   * record in this browser, and the error is thrown. The old relay board is only deleted after the replacement is
   * saved locally and the relay confirms persistence. The old local record is retained until the final merged state
   * has been saved locally and acknowledged by the new relay.
   */
  async reshare(password: string, createToken: string): Promise<{ oldDeleted: boolean; stored: boolean }> {
    const old = this.session;
    if (!old.sync) throw new Error("Only a shared board can be shared again");
    requireStrongPassword(password);
    const board = new BoardDoc(old.board.encode());
    const settings = new SessionDoc(board);
    settings.endWriting();
    settings.destroy();
    const { view, draft } = old.record;
    const record = { ...newInfo(board), view, ...(draft ? { draft } : {}) };
    let lossAccepted: boolean;
    try {
      lossAccepted = await this.register(record, board);
    } catch (error) {
      board.destroy();
      throw error;
    }
    await this.switchTo(this.startSession(record, board), lossAccepted, false);
    const endOld = (): void => {
      this.endSession(old);
      old.facilitation.forget();
    };
    if (old.facilitation.moderation.moderating) this.facilitation.setModerating(true);
    const replacement = this.session;
    let stored: boolean;
    try {
      stored = await this.share(password, createToken);
    } catch (error) {
      this.markUnsaved(old, "state");
      if (!(await this.flush(old))) keepLastChanges(old.record.id, old.board.encode(old.stored));
      endOld();
      throw error;
    }
    board.merge(old.board.encode());
    this.markUnsaved(old, "state");
    const oldStored = await this.flush(old);
    board.merge(old.board.encode());
    this.markUnsaved(replacement, "state");
    const copyStored = stored && await this.flush(replacement);
    const copySynced = copyStored && await replacement.sync!.flush();
    const oldDeleted = oldStored && copySynced && await old.sync.deleteBoard();
    board.merge(old.board.encode());
    this.markUnsaved(old, "state");
    const finalOldStored = await this.flush(old);
    if (!finalOldStored || old.unsaved) keepLastChanges(old.record.id, old.board.encode(old.stored));
    board.merge(old.board.encode());
    endOld();
    this.markUnsaved(replacement, "state");
    stored = copyStored && await this.flush(replacement);
    const synced = stored && await replacement.sync!.flush();
    if (oldDeleted && finalOldStored && stored && synced && (await completed(this.reported(deleteBoard(old.record.id))))) this.unlist(old.record.id);
    this.emit();
    return { oldDeleted, stored };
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
    const session: Session = { record, board, awareness, tabs: new TabSync(record.id, board.doc), facilitation, stored: board.vector };
    awareness.setLocalState(this.presence(session));
    if (record.keys && syncAvailable()) session.sync = this.connect(session, record.keys);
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

  /** Connects to the relay with `keys`; with a `createToken`, also creates the board there (see `SyncClient`). */
  private connect(session: Session, keys: BoardKeys, createToken?: string): SyncClient {
    const { record, board, awareness } = session;
    return new SyncClient(
      record.id,
      board.doc,
      awareness,
      keys,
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

  /**
   * Saves the open board before it is left, again for every change that arrived while it was being saved. When that
   * fails, `mayLoseChanges` decides, unless the loss was accepted before: staying throws `SaveError`. The changes stay
   * unsaved either way, so they are only lost once the board is in fact left. An answer is about the board it was asked
   * for: when another one opened meanwhile, that one is saved in turn. Says whether the loss is accepted.
   */
  private async leave(lossAccepted = false): Promise<boolean> {
    const session = this.session;
    while (await this.flush()) if (!session.unsaved || !this.records.has(session.record.id)) return lossAccepted;
    if (!lossAccepted && !(await this.mayLoseChanges(session.board.name))) throw new SaveError();
    return session === this.session || this.leave();
  }

  /**
   * Opens `session` in place of the open board, unless that one cannot be left (see `leave`): then `session` ends.
   * With `lossAccepted`, the person already agreed to lose what the open board could not save. The board left is
   * closed unless `endPrevious` is false, when the caller ends it later.
   */
  private async switchTo(session: Session, lossAccepted = false, endPrevious = true): Promise<void> {
    try {
      await this.leave(lossAccepted);
    } catch (error) {
      if (session !== this.session) this.endSession(session);
      this.emit();
      throw error;
    }
    const previous = this.session;
    this.session = session;
    this.store.open(session.record.id, session.board, session.record.view);
    this.activate(session);
    if (previous !== session && endPrevious) {
      this.endSession(previous);
      previous.facilitation.forget();
    }
    this.emitModeration();
  }

  private activate(session: Session): void {
    write(LAST_BOARD_KEY, session.record.id);
    rememberOpened(session.record.id);
    session.board.doc.on("update", () => {
      if (this.session !== session) return;
      if (session.record.name !== session.board.name) {
        session.record.name = session.board.name;
        this.emit();
      }
      this.scheduleSave("state");
    });
    const kept = lastChanges(session.record.id);
    if (kept !== undefined) {
      mergeLastChanges(kept, (update) => session.board.merge(update));
      this.scheduleSave("state");
    }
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

  /**
   * Stores a new board and lists it. A board is never listed before it is stored: when it cannot be, or the open
   * board cannot be left, this throws `SaveError` and nothing changed. Says whether the person accepted to lose what
   * the open board could not save, for the `switchTo` that follows.
   */
  private async register(record: BoardInfo, board: BoardDoc, signal?: AbortSignal): Promise<boolean> {
    const lossAccepted = await this.leave();
    signal?.throwIfAborted();
    await this.reported(saveBoard(withState(record, board)));
    this.records.set(record.id, record);
    return lossAccepted;
  }

  /** Stores a new board (see `register`) and opens it. */
  private async openNew(record: BoardInfo, board: BoardDoc): Promise<void> {
    let lossAccepted: boolean;
    try {
      lossAccepted = await this.register(record, board);
    } catch (error) {
      board.destroy();
      throw error;
    }
    await this.switchTo(this.startSession(record, board), lossAccepted);
  }

  /** `reading`, whose failure is reported to `onReadError` listeners and thrown as `ReadError`. */
  private async read<T>(reading: Promise<T>): Promise<T> {
    try {
      return await reading;
    } catch (error) {
      console.error("Tafel could not read the boards in this browser", error);
      this.readErrors.emit();
      throw new ReadError();
    }
  }

  /** `write`, whose failure is reported as a failed save and thrown as `SaveError`. */
  private async reported<T>(write: Promise<T>): Promise<T> {
    try {
      return await write;
    } catch (error) {
      this.saveFailed(error);
      throw new SaveError();
    }
  }

  /** The page may be gone before the save is done, so what it would store is also kept where that takes no time. */
  private saveOnLeave(): void {
    this.leaving.emit();
    const { record, board, unsaved, saving, stored } = this.session;
    if ((unsaved === "state" || saving === "state") && this.records.has(record.id)) keepLastChanges(record.id, board.encode(stored));
    void this.flush();
  }

  private scheduleSave(change: "view" | "state"): void {
    this.markUnsaved(this.session, change);
    clearTimeout(this.saveTimer);
    const now = performance.now();
    if (change === "state") this.saveBy ??= now + MAX_SAVE_WAIT_MS;
    const delay = Math.max(0, Math.min(SAVE_DELAY_MS, (this.saveBy ?? Infinity) - now));
    this.saveTimer = setTimeout(() => void this.flush(), delay);
  }

  private markUnsaved(session: Session, change: "view" | "state"): void {
    if (session.unsaved !== "state") session.unsaved = change;
  }

  /**
   * Saves what changed on `session`, after the saves already under way. On failure it keeps the change unsaved, so
   * the next save retries, and reports it. False if it failed.
   */
  private flush(session: Session = this.session): Promise<boolean> {
    if (session === this.session) {
      clearTimeout(this.saveTimer);
      this.saveBy = undefined;
    }
    const saved = this.saving.then(() => this.saveChanges(session));
    this.saving = saved;
    return saved;
  }

  private async saveChanges(session: Session): Promise<boolean> {
    const change = session.unsaved;
    if (!change || !this.records.has(session.record.id)) return true;
    session.unsaved = undefined;
    session.saving = change;
    try {
      await this.save(session, change === "view");
      return true;
    } catch (error) {
      this.markUnsaved(session, change);
      this.saveFailed(error);
      return false;
    } finally {
      session.saving = undefined;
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
   * Changes kept when a page was left are stored along, and only then forgotten.
   */
  private async save(session: Session, viewOnly = false): Promise<void> {
    const { record, board } = session;
    let kept: string | undefined;
    let sharedElsewhere: BoardKeys | undefined;
    let vector = session.stored;
    await saveMerged(record.id, (stored) => {
      if (stored && viewOnly) return { ...stored, view: record.view };
      if (stored) {
        board.merge(stored.state);
        if (!record.keys && stored.keys) record.keys = sharedElsewhere = stored.keys;
      }
      kept = lastChanges(record.id);
      if (kept !== undefined) mergeLastChanges(kept, (update) => board.merge(update));
      vector = board.vector;
      record.updatedAt = Date.now();
      return withState(record, board);
    });
    session.stored = vector;
    if (kept !== undefined) forgetLastChanges(record.id, kept);
    if (sharedElsewhere) this.connectShared(session, sharedElsewhere);
  }

  private emit(): void {
    this.syncStoreSession();
    this.changes.emit();
  }
}
