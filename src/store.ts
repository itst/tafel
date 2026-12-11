import { LOCAL_ORIGIN, type BoardDoc } from "./boardDoc";
import { latestPerFrame } from "./frameBatch";
import { Listeners } from "./listeners";
import type { Item, Point, View } from "./model";
import type { TimerState } from "./moderation";

export type Peer = { id: number; name: string; color: string; cursor?: Point; moderating: boolean; timer?: TimerState };

/**
 * The open board as seen by the UI: items, view, selection, peers and undo. Items are immutable.
 * Listeners hear about local changes at once, and about changes from elsewhere (other people, other tabs, cursors)
 * at most once per animation frame.
 */
export class Store {
  private board: BoardDoc;
  private boardKey: string;
  private currentView: View;
  private selected: ReadonlySet<string> = new Set();
  private currentPeers: Peer[] = [];
  private readonly changes = new Listeners();
  private readonly viewChanges = new Listeners<[View]>();
  private readonly remoteChanges = latestPerFrame<void>(() => this.emit());
  private itemsAtLastEmit?: Item[];

  constructor(id: string, board: BoardDoc, view: View) {
    this.boardKey = id;
    this.board = board;
    this.currentView = view;
    board.doc.on("update", this.onDocUpdate);
  }

  get boardId(): string {
    return this.boardKey;
  }

  get name(): string {
    return this.board.name;
  }

  get items(): Item[] {
    return this.board.items;
  }

  get selection(): ReadonlySet<string> {
    return this.selected;
  }

  get view(): View {
    return this.currentView;
  }

  get peers(): Peer[] {
    return this.currentPeers;
  }

  find(id: string): Item | undefined {
    return this.items.find((item) => item.id === id);
  }

  subscribe(listener: () => void): () => void {
    return this.changes.add(listener);
  }

  onViewChange(listener: (view: View) => void): () => void {
    return this.viewChanges.add(listener);
  }

  open(id: string, board: BoardDoc, view: View): void {
    this.board.doc.off("update", this.onDocUpdate);
    this.boardKey = id;
    this.board = board;
    this.currentView = view;
    this.selected = new Set();
    this.currentPeers = [];
    board.doc.on("update", this.onDocUpdate);
    this.emit();
  }

  /** Starts a new undo step; subsequent `replace` calls merge into it until the next checkpoint or commit. */
  checkpoint(): void {
    this.board.undoManager.stopCapturing();
  }

  /** Reverts everything `replace` changed since the last `checkpoint` and leaves no undo or redo step behind. */
  cancelStep(): void {
    const { undoManager } = this.board;
    undoManager.stopCapturing();
    undoManager.undo();
    undoManager.clear(false, true);
  }

  replace(items: Item[]): void {
    this.board.apply(items);
  }

  /** Writes `items` as one undo step; does nothing when every item is the same object as before. */
  commit(items: Item[]): void {
    const current = this.items;
    if (items.length === current.length && items.every((item, i) => item === current[i])) return;
    this.board.undoManager.stopCapturing();
    this.board.apply(items);
    this.board.undoManager.stopCapturing();
  }

  undo(): void {
    this.board.undoManager.undo();
  }

  redo(): void {
    this.board.undoManager.redo();
  }

  select(ids: Iterable<string>): void {
    this.selected = new Set(ids);
    this.emit();
  }

  setView(view: View): void {
    this.currentView = view;
    this.viewChanges.emit(view);
    this.emit();
  }

  rename(name: string): void {
    this.board.rename(name);
  }

  setPeers(peers: Peer[]): void {
    this.currentPeers = peers;
    this.remoteChanges.push();
  }

  private onDocUpdate = (_update: Uint8Array, origin: unknown): void => {
    if (origin === LOCAL_ORIGIN || origin === this.board.undoManager) this.emit();
    else this.remoteChanges.push();
  };

  private emit(): void {
    this.remoteChanges.cancel();
    if (this.items !== this.itemsAtLastEmit) {
      this.itemsAtLastEmit = this.items;
      this.dropMissingFromSelection();
    }
    this.changes.emit();
  }

  private dropMissingFromSelection(): void {
    const ids = new Set(this.items.map((item) => item.id));
    if ([...this.selected].some((id) => !ids.has(id))) {
      this.selected = new Set([...this.selected].filter((id) => ids.has(id)));
    }
  }
}
