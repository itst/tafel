import { LOCAL_ORIGIN, type BoardDoc } from "./boardDoc";
import { latestPerFrame } from "../frameBatch";
import { Listeners } from "../listeners";
import { containsBox, isBoxItem, isLocked, type Box, type Item, type Point, type Tool, type View } from "./model";
import type { Gather } from "../session/gather";
import type { TimerState } from "../session/moderation";
import { withBoxes } from "./ops";
import { withAngle } from "./rotation";
import { toolAllowed } from "../session/toolset";
import { concealedIds, hiddenFrameIds } from "../session/reveal";

/** How often a drag is written to the board; in between, only this browser shows it. */
const DRAG_WRITE_MS = 100;

export type Peer = { id: number; name: string; color: string; cursor?: Point; moderating: boolean; timer?: TimerState; gather?: Gather };

const NONE: ReadonlySet<string> = new Set();

type Turn = { id: string; angle: number };
/**
 * A drag in progress: where the dragged items are now or how far one is turned, whether the board has been changed by it
 * yet, and how many undo steps there were before it.
 */
type Drag = { boxes: ReadonlyMap<string, Box>; turn?: Turn; written: boolean; stepsBefore: number; nextWrite?: ReturnType<typeof setTimeout> };

const withTurn = (item: Item, { id, angle }: Turn): Item => (item.id === id && !isLocked(item) ? withAngle(item, angle) : item);

/**
 * The open board as seen by the UI: items, view, selection, peers and undo. Items are immutable.
 * Listeners hear about local changes at once, and about changes from elsewhere (other people, other tabs, cursors)
 * at most once per animation frame.
 */
export class Store {
  private board: BoardDoc;
  private boardKey: string;
  private sessionToken = {};
  private currentView: View;
  private selected: ReadonlySet<string> = new Set();
  private currentPeers: Peer[] = [];
  private readonly changes = new Listeners();
  private readonly viewChanges = new Listeners<[View]>();
  private readonly concealedSelections = new Listeners();
  private hidden: ReadonlySet<string> = NONE;
  private guided = false;
  private layoutLocked = false;
  private tools?: ReadonlySet<Tool>;
  /** What is hidden and concealed, kept until the items or the session change. */
  private concealment?: { items: Item[]; hidden: ReadonlySet<string>; frames: ReadonlySet<string>; concealed: ReadonlySet<string> };
  private readonly remoteChanges = latestPerFrame<void>(() => this.emit());
  private itemsAtLastEmit?: Item[];
  private drag?: Drag;
  /** The board's items with the dragged ones moved or turned, kept until either changes. */
  private dragged?: { from: Item[]; boxes: ReadonlyMap<string, Box>; turn?: Turn; items: Item[] };

  constructor(id: string, board: BoardDoc, view: View) {
    this.boardKey = id;
    this.board = board;
    this.currentView = view;
    board.doc.on("update", this.onDocUpdate);
  }

  get boardSession(): object {
    return this.sessionToken;
  }

  get boardId(): string {
    return this.boardKey;
  }

  get name(): string {
    return this.board.name;
  }

  /** How many items the board holds beyond its limits and so does not show (see `BoardDoc.overLimit`). */
  get overLimit(): number {
    return this.board.overLimit;
  }

  /** The board's items, those being dragged at their current position. */
  get items(): Item[] {
    const { items } = this.board;
    if (!this.drag) return items;
    const { boxes, turn } = this.drag;
    if (this.dragged?.from !== items || this.dragged.boxes !== boxes || this.dragged.turn !== turn) {
      const turned = turn && items.some((item) => item.id === turn.id && withTurn(item, turn) !== item);
      this.dragged = { from: items, boxes, turn, items: turned ? items.map((item) => withTurn(item, turn)) : withBoxes(items, boxes) };
    }
    return this.dragged.items;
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

  /** Hidden frames on the board, whoever looks. */
  get hiddenFrames(): ReadonlySet<string> {
    return this.currentConcealment().frames;
  }

  /** Hidden frames shown to this person as covers; none unless guided. */
  get covered(): ReadonlySet<string> {
    return this.guided ? this.hiddenFrames : NONE;
  }

  /** Items this person does not get to see or select; none unless guided. */
  get concealed(): ReadonlySet<string> {
    return this.guided ? this.currentConcealment().concealed : NONE;
  }

  /** False for a guided person while moderators keep the layout locked. */
  get canUnlock(): boolean {
    return !(this.guided && this.layoutLocked);
  }

  /** Whether this person is offered `tool`; a guided person only what moderators chose. */
  allowsTool(tool: Tool): boolean {
    return toolAllowed(tool, this.tools, this.guided);
  }

  /** True while moderators have limited what this person adds. */
  get toolsLimited(): boolean {
    return this.guided && this.tools !== undefined;
  }

  /** Whether an item added at `box` would vanish for this person at once, lying fully inside a covered frame. */
  wouldConceal(box: Box): boolean {
    const { covered } = this;
    return covered.size > 0 && this.items.some((item) => covered.has(item.id) && isBoxItem(item) && containsBox(item, box));
  }

  /** What moderators have set (hidden frames, locked layout, tools), and whether that applies to this person. */
  setSession(hidden: ReadonlySet<string>, guided: boolean, layoutLocked = false, tools?: ReadonlySet<Tool>): void {
    if (hidden === this.hidden && guided === this.guided && layoutLocked === this.layoutLocked && tools === this.tools) return;
    this.tools = tools;
    this.hidden = hidden;
    this.guided = guided;
    this.layoutLocked = layoutLocked;
    this.emit();
  }

  /** Runs `listener` when a selected item was deselected because it became concealed. */
  onConcealedSelection(listener: () => void): () => void {
    return this.concealedSelections.add(listener);
  }

  private currentConcealment(): NonNullable<Store["concealment"]> {
    const { items, hidden } = this;
    if (this.concealment?.items !== items || this.concealment.hidden !== hidden) {
      this.concealment = { items, hidden, frames: hiddenFrameIds(items, hidden), concealed: concealedIds(items, hidden) };
    }
    return this.concealment;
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
    this.stopDrag();
    this.board.doc.off("update", this.onDocUpdate);
    this.sessionToken = {};
    this.boardKey = id;
    this.board = board;
    this.currentView = view;
    this.selected = new Set();
    this.currentPeers = [];
    this.hidden = NONE;
    this.guided = false;
    this.layoutLocked = false;
    this.tools = undefined;
    this.concealment = undefined;
    board.doc.on("update", this.onDocUpdate);
    this.emit();
  }

  /**
   * Moves or resizes the items named in `boxes`. The first call starts a drag, which is one undo step until `endDrag`
   * or `cancelDrag`. Only boxes are given, never whole items, so a drag cannot undo what others change meanwhile.
   */
  dragTo(boxes: ReadonlyMap<string, Box>): void {
    const drag = (this.drag ??= this.startDrag());
    drag.boxes = boxes;
    if (drag.nextWrite === undefined) this.writeDrag(drag);
    else this.emit();
  }

  /**
   * Turns item `id`, as part of a drag that `endDrag` or `cancelDrag` ends. Unlike positions, the angle is part of the
   * item, so it is written only at the end: every write sends the whole item and would undo what others change in it.
   */
  turnTo(id: string, angle: number): void {
    const drag = (this.drag ??= this.startDrag());
    drag.turn = { id, angle };
    this.emit();
  }

  /** Whether items are being moved, resized or turned. */
  get dragging(): boolean {
    return this.drag !== undefined;
  }

  /** Writes the final position or angle of a drag, if one is in progress; listeners hear of the end in any case. */
  endDrag(): void {
    if (!this.drag) return;
    const { items } = this;
    const written = items === this.board.items;
    this.stopDrag();
    this.board.apply(items);
    this.board.undoManager.stopCapturing();
    if (written) this.emit();
  }

  /** Puts dragged items back, if a drag is in progress, and leaves no undo or redo step behind. */
  cancelDrag(): void {
    const drag = this.stopDrag();
    if (!drag) return;
    if (drag.written) this.board.undoSince(drag.stepsBefore);
    this.emit();
  }

  private startDrag(): Drag {
    this.board.undoManager.stopCapturing();
    return { boxes: new Map(), written: false, stepsBefore: this.board.undoManager.undoStack.length };
  }

  private writeDrag(drag: Drag): void {
    drag.nextWrite = setTimeout(() => {
      const current = this.drag;
      if (!current) return;
      current.nextWrite = undefined;
      if (this.items !== this.board.items) this.writeDrag(current);
    }, DRAG_WRITE_MS);
    const { items } = this;
    if (items === this.board.items) return this.emit();
    drag.written = true;
    this.board.apply(items);
  }

  private stopDrag(): Drag | undefined {
    const { drag } = this;
    clearTimeout(drag?.nextWrite);
    this.drag = undefined;
    this.dragged = undefined;
    return drag;
  }

  /** Writes `items` as one undo step; does nothing when every item is the same object as before. */
  commit(items: Item[]): void {
    const current = this.items;
    if (items.length === current.length && items.every((item, i) => item === current[i])) return;
    this.board.undoManager.stopCapturing();
    this.board.apply(items);
    this.board.undoManager.stopCapturing();
  }

  get canUndo(): boolean {
    return this.board.undoManager.canUndo();
  }

  get canRedo(): boolean {
    return this.board.undoManager.canRedo();
  }

  /** Does nothing during a drag, whose next step would bring the undone position back. */
  undo(): void {
    if (this.drag) return;
    this.board.undo();
  }

  /** Does nothing during a drag, like `undo`. */
  redo(): void {
    if (this.drag) return;
    this.board.redo();
  }

  /** Concealed items and covered frames are left out, so a guided person cannot move or delete what is hidden. */
  select(ids: Iterable<string>): void {
    const { concealed, covered } = this;
    this.selected = new Set([...ids].filter((id) => !concealed.has(id) && !covered.has(id)));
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
    this.dropConcealedFromSelection();
    this.changes.emit();
  }

  private dropConcealedFromSelection(): void {
    const { concealed, covered } = this;
    const hidden = (id: string): boolean => concealed.has(id) || covered.has(id);
    if (covered.size === 0 || ![...this.selected].some(hidden)) return;
    this.selected = new Set([...this.selected].filter((id) => !hidden(id)));
    this.concealedSelections.emit();
  }

  private dropMissingFromSelection(): void {
    const ids = new Set(this.items.map((item) => item.id));
    if ([...this.selected].some((id) => !ids.has(id))) {
      this.selected = new Set([...this.selected].filter((id) => ids.has(id)));
    }
  }
}
