import {
  boundsOf,
  boxFromPoints,
  createBoxItem,
  DEFAULT_SIZES,
  hasText,
  INK_COLORS,
  isBoxItem,
  isCreatableKind,
  isLocked,
  MIN_SIZE,
  type BoxItem,
  type ConnectorEnds,
  type ConnectorRoute,
  type CreatableKind,
  type Format,
  type Item,
  type Point,
  type Tool,
} from "../board/model";
import { bringToFront, cloneItems, extractSubset, moveItems, removeItems, sendToBack, updateItems, withFrameContents } from "../board/ops";
import { boardStops, describeStop, firstStop, nextStop, type Stop } from "./boardStops";
import { expandGroups, groupItems, lockGroupState, setLocked, ungroupItems, unlockedIds } from "../board/groups";
import { latestPerFrame } from "../frameBatch";
import { Listeners } from "../listeners";
import { turnTolerance, withAngle } from "../board/rotation";
import type { Overlay, Renderer } from "./render";
import { importImage } from "../board/images";
import { MAX_BOARD_BYTES, MAX_BOARD_ITEMS } from "../../shared/protocol";
import { withinBoardLimits } from "../board/sanitize";
import { alignItems, arrangeGrid, arrangeUnits, distributeItems, makeSameSize, type ArrangeAction } from "../board/arrange";
import { isResizeHandle, RESIZE_HANDLES } from "./snap";
import { copyToFrame } from "../session/nextStep";
import { splitNote, splittable } from "../board/splitNote";
import type { Store } from "../board/store";
import type { VoteResult } from "../session/voting";
import { dragThreshold, isDoubleTap, type Tap } from "./touch";
import { ClipboardCommands } from "./clipboardCommands";
import { classifyImageFiles, placeImages, reencodeNotices } from "./imageImport";
import { isTypingTarget, keyCommand, type KeyPress, type KeyCommand } from "./keys";
import { pressGesture, pressItem } from "./press";
import { TextEditor } from "./textEditor";
import { applyOption, optionsState, type ItemOption } from "./itemOptions";
import { t } from "../i18n";
import { SNAP_DISTANCE, type Gesture } from "./gesture";
import { Connect, Create, Ink } from "./drawGestures";
import { labelAtPoint, LabelDrag, Move, Resize, Turn } from "./itemGestures";
import { Marquee } from "./marquee";
import { Pan, Pinch, TouchPan, type TouchHost } from "./viewGestures";
import { Viewport } from "./viewport";

const PASTE_OFFSET = 24;
/** How long after a double tap a `dblclick` is taken as the browser's echo of it and ignored. */
const DOUBLE_TAP_ECHO_MS = 1000;

/** A press that may become a tap: where and when it started, and whether it has moved beyond the drag threshold. */
type Press = {
  pointerId: number;
  pointerType: string;
  target: EventTarget | null;
  x: number;
  y: number;
  moved: boolean;
};

/** Whether double-clicking `item` edits its text or label. */
const isEditable = (item: Item): boolean => !isLocked(item) && (item.kind === "connector" || hasText(item));

/**
 * Translates pointer, keyboard and clipboard input into store changes. It keeps track of the pointers on the canvas
 * and decides which `Gesture` a press starts; what each gesture then does is in its own module, and what the canvas
 * shows of the board in `viewport`.
 */
export class Controller {
  tool: Tool = "select";
  inkColor = INK_COLORS[0];
  connectorRoute: ConnectorRoute = "straight";
  connectorEnds: ConnectorEnds = "end";
  /** Which part of the board the canvas shows: zoom, fit, going to a frame, positions on the board. */
  readonly viewport: Viewport;
  private gesture?: Gesture;
  private overlay: Overlay = {};
  private spaceDown = false;
  private lastPointer?: Point;
  /** Client positions of the fingers currently on the canvas, by pointer id. */
  private readonly touches = new Map<number, { clientX: number; clientY: number }>();
  /** The pointer driving `gesture`; other pointers neither move nor end it. */
  private gesturePointer?: number;
  private selectionBeforeGesture: ReadonlySet<string> = new Set();
  private slop = dragThreshold("mouse");
  private press?: Press;
  private lastTap?: Tap;
  private lastDoubleTapAt = -Infinity;
  /** The kind of pointer that last pressed the canvas. */
  private lastPressType = "mouse";
  /** Set once an Apple Pencil (or other pen) touches the canvas; from then on fingers pan in the pen tool. */
  private pencilSeen = false;
  private readonly toolChanges = new Listeners<[Tool]>();
  private readonly selectSeveralChanges = new Listeners<[boolean]>();
  /** Touch replacement for Shift-click: while on, a tap adds an item to the selection or removes it. */
  private selectSeveral = false;
  private readonly notices = new Listeners<[string]>();
  private readonly spoken = new Listeners<[string]>();
  private readonly barWanted = new Listeners();
  /**
   * Pointer moves during a gesture are applied at most once per frame, so a drag writes one document change per frame.
   * Pen strokes record every move as it arrives (`Gesture.sample`); only redrawing the draft waits for the frame.
   */
  private readonly pointerMoves = latestPerFrame((e: PointerEvent) => this.gesture?.move(e));
  /** Where copied text gets its vote totals from. */
  voteResults: () => VoteResult[] = () => [];
  private readonly text: TextEditor;
  private readonly clipboard: ClipboardCommands;
  /** What the gestures reach of this controller. */
  private readonly host: TouchHost;

  constructor(
    private readonly store: Store,
    private readonly renderer: Renderer,
  ) {
    const svg = renderer.svg;
    const viewport = new Viewport(store, svg, () => this.touches.size > 0);
    this.viewport = viewport;
    this.host = {
      store,
      renderer,
      viewport,
      slop: () => this.slop,
      show: (overlay) => {
        this.overlay = overlay;
      },
      draw: () => this.draw(),
      selectingSeveral: () => this.selectSeveral,
      stopSelectingSeveral: () => this.setSelectSeveral(false),
      become: (current, next) => {
        if (this.gesture !== current) return false;
        this.gesture = next;
        return true;
      },
    };
    this.text = new TextEditor(store, renderer, (message) => this.notify(message));
    store.onConcealedSelection(() => this.notify(t("That area is hidden for now")));
    store.subscribe(() => {
      if (!store.allowsTool(this.tool)) this.setTool("select");
    });
    this.clipboard = new ClipboardCommands(store, {
      editableSelection: () => this.editableSelection(),
      deleteSelection: () => this.deleteSelection(),
      pastePoint: () => this.lastPointer ?? viewport.center(),
      viewportCenter: () => viewport.center(),
      insertCopies: (items, dx, dy) => this.insertCopies(items, dx, dy),
      insertImages: (files, at) => this.insertImages(files, at),
      addAndSelect: (items) => this.addAndSelect(items),
      voteResults: () => this.voteResults(),
      notify: (message) => this.notify(message),
    });
    svg.addEventListener("pointerdown", this.onPointerDown);
    svg.addEventListener("mousedown", this.onMouseDown);
    svg.addEventListener("dblclick", this.onDoubleClick);
    svg.addEventListener("contextmenu", this.onContextMenu);
    svg.addEventListener("dragover", (e) => e.preventDefault());
    svg.addEventListener("drop", this.onDrop);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    for (const type of ["touchstart", "touchend", "touchcancel"] as const)
      window.addEventListener(type, this.forgetLostTouches, { capture: true, passive: true });
    window.addEventListener("pointercancel", this.onPointerCancel);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.releaseSpace);
    store.subscribe(() => {
      if (store.selection.size === 0) this.setSelectSeveral(false);
      this.text.follow();
      this.draw();
    });
  }

  get selectingSeveral(): boolean {
    return this.selectSeveral;
  }

  onSelectSeveralChange(listener: (on: boolean) => void): void {
    this.selectSeveralChanges.add(listener);
  }

  /** Turns "Select several" on or off; it ends by itself when the selection becomes empty or the tool changes. */
  setSelectSeveral(on: boolean): void {
    if (this.selectSeveral === on) return;
    this.selectSeveral = on;
    this.selectSeveralChanges.emit(on);
  }

  onToolChange(listener: (tool: Tool) => void): void {
    this.toolChanges.add(listener);
  }

  /** Messages for the user, e.g. why something was not added. */
  onNotice(listener: (message: string) => void): void {
    this.notices.add(listener);
  }

  /** What a screen reader should say, since the keyboard selected something. */
  onSpoken(listener: (text: string) => void): void {
    this.spoken.add(listener);
  }

  /** Someone wants to go on in the bar of the selection with the keyboard. */
  onBarWanted(listener: () => void): void {
    this.barWanted.add(listener);
  }

  /** A tool moderators switched off for this person is refused with a notice. */
  setTool(tool: Tool): void {
    if (!this.store.allowsTool(tool)) return this.notify(t("The moderator has switched that tool off for now"));
    this.finishEditing();
    this.setSelectSeveral(false);
    this.tool = tool;
    this.renderer.svg.dataset.tool = tool;
    if (tool !== "select") this.store.select([]);
    this.toolChanges.emit(tool);
  }

  draw(): void {
    this.renderer.render(this.store, this.overlay);
  }

  /**
   * Applies an item option (see `applyOption`) to the editable selection as one undo step. A choice of line color, route
   * or arrowheads also becomes that of new strokes or connectors.
   */
  setItemOption(option: ItemOption): void {
    if (typeof option === "object") {
      if ("target" in option && option.target === "stroke") this.inkColor = option.color;
      if ("route" in option) this.connectorRoute = option.route;
      if ("ends" in option) this.connectorEnds = option.ends;
    }
    const { store } = this;
    store.commit(updateItems(store.items, this.editableSelection(), (item) => applyOption(item, option)));
    this.toolChanges.emit(this.tool);
  }

  /** Turns item `id` to `angle`, as one undo step. */
  setAngle(id: string, angle: number): void {
    const { store } = this;
    store.commit(updateItems(store.items, unlockedIds(store.items, [id]), (item) => withAngle(item, angle)));
  }

  /**
   * Which formats the text selected in the label being edited has, or else all the text of the selected items;
   * undefined if there is none that can be formatted.
   */
  formatState(): Record<Format, boolean> | undefined {
    if (this.isEditingText()) return this.text.formats;
    return optionsState(this.store.items.filter((item) => this.store.selection.has(item.id))).formats;
  }

  /** Sets `format` on the text `formatState` is about, or takes it off if all of it has it. */
  toggleFormat(format: Format): void {
    if (this.isEditingText()) {
      this.text.toggleFormat(format);
      return;
    }
    const state = this.formatState();
    if (state) this.setItemOption({ format, on: !state[format] });
  }

  /** Calls `listener` when `formatState` may have changed while a label is edited, and when that starts or ends. */
  onFormatsChange(listener: () => void): void {
    this.text.onFormatsChange(listener);
  }

  /** Aligns, distributes, grids or equalises the selection as one undo step; does nothing if nothing would change. */
  arrangeSelection(action: ArrangeAction): void {
    const next = this.arranged(action);
    this.store.commit(next);
  }

  private arranged(action: ArrangeAction): Item[] {
    const { items, selection } = this.store;
    if (action === "grid") return arrangeGrid(items, selection);
    if (action === "same-size") return makeSameSize(items, selection);
    if ("align" in action) return alignItems(items, selection, action.align);
    return distributeItems(items, selection, action.distribute);
  }

  /** The selected items that are not locked: the only ones commands may change. */
  private editableSelection(): Set<string> {
    return unlockedIds(this.store.items, this.store.selection);
  }

  deleteSelection(): void {
    const ids = this.editableSelection();
    this.store.commit(removeItems(this.store.items, ids));
    this.store.select([...this.store.selection].filter((id) => !ids.has(id)));
  }

  bringSelectionToFront(): void {
    this.store.commit(bringToFront(this.store.items, this.editableSelection()));
  }

  sendSelectionToBack(): void {
    this.store.commit(sendToBack(this.store.items, this.editableSelection()));
  }

  toggleLockSelection(): void {
    const { store } = this;
    const selected = store.items.filter((item) => store.selection.has(item.id));
    if (!lockGroupState(store.items, store.selection, store.canUnlock).canToggleLock) return;
    store.commit(setLocked(store.items, store.selection, !selected.every(isLocked)));
  }

  groupSelection(): void {
    const next = groupItems(this.store.items, this.store.selection);
    this.store.commit(next);
  }

  ungroupSelection(): void {
    const next = ungroupItems(this.store.items, this.editableSelection());
    this.store.commit(next);
  }

  /** Replaces the selected note by one sticky note per line, as one undo step. */
  splitSelection(): void {
    const { store } = this;
    const note = splittable(store.items, store.selection);
    if (!note) return;
    const split = splitNote(store.items, note);
    if (withinBoardLimits(split.items) !== split.items) return this.notify(t("This board is too full to split that note."));
    if (this.refuseConcealed(split.items.filter((item) => split.notes.has(item.id)))) return;
    store.commit(split.items);
    store.select(split.notes);
  }

  duplicateSelection(): void {
    this.insertCopies(extractSubset(this.store.items, this.store.selection), PASTE_OFFSET, PASTE_OFFSET);
  }

  /**
   * Copies the stickies `ids` into the frame `to` and locks the originals (see `copyToFrame`), as one undo step, then
   * goes there with the copies selected. Undefined if nothing was copied; a full board is reported via `onNotice`.
   */
  copyStickies(ids: ReadonlySet<string>, to: string, from?: string): { copied: number; outside: number } | undefined {
    const { store } = this;
    const copy = copyToFrame(store.items, ids, to, from);
    if (!copy || !this.commitWithinLimits(copy.items)) return undefined;
    store.select(copy.copies);
    const frame = store.find(to);
    if (frame?.kind === "frame") this.viewport.goToFrame(frame);
    return { copied: copy.copies.size, outside: copy.outside };
  }

  /**
   * Adds image files up to 4 MB: simple SVGs as icons, everything else re-encoded as clean PNG/JPEG without metadata.
   * Skipped files are reported via `onNotice`, all at once so that they share a toast.
   */
  async insertImages(files: File[], at: Point = this.viewport.center()): Promise<void> {
    const session = this.store.boardSession;
    const { accepted, notices } = classifyImageFiles(files);
    const results = await Promise.allSettled(accepted.map((file) => importImage(file)));
    if (session !== this.store.boardSession) return;
    for (const notice of [...notices, ...reencodeNotices(accepted, results)]) this.notify(notice);
    this.addAndSelect(placeImages(results, at, PASTE_OFFSET));
  }

  /** True while a label is being edited. */
  isEditingText(): boolean {
    return this.text.editingId !== undefined;
  }

  notify(message: string): void {
    this.notices.emit(message);
  }

  /**
   * Adds items in front of (or, for frames, behind) the rest: all of them, or none if one would vanish in a frame hidden
   * from this person or the board would exceed its limits.
   */
  private add(items: Item[], position: "front" | "back" = "front"): boolean {
    if (items.length === 0 || this.refuseConcealed(items)) return false;
    return this.commitWithinLimits(position === "back" ? [...items, ...this.store.items] : [...this.store.items, ...items]);
  }

  /** Whether one of the new `items` would vanish in a frame hidden from this person; says so then. */
  private refuseConcealed(items: Item[]): boolean {
    const refused = items.some((item) => isBoxItem(item) && this.store.wouldConceal(item));
    if (refused) this.notify(t("That area is hidden for now"));
    return refused;
  }

  /** Writes `next` as one undo step; beyond the board's limits it says so instead and returns false. */
  private commitWithinLimits(next: Item[]): boolean {
    if (withinBoardLimits(next) !== next) {
      const megabytes = MAX_BOARD_BYTES / 1024 / 1024;
      this.notify(
        t("This board is full (at most {items} items and {megabytes} MB). Remove something or start a new board.", { items: MAX_BOARD_ITEMS, megabytes }),
      );
      return false;
    }
    this.store.commit(next);
    return true;
  }

  /** Adds `items` in front and selects them; false if nothing was added. */
  private addAndSelect(items: Item[]): boolean {
    if (!this.add(items)) return false;
    this.store.select(items.map((item) => item.id));
    return true;
  }

  private itemAt(target: EventTarget | null): Item | undefined {
    const id = target instanceof Element ? target.closest("[data-id]")?.getAttribute("data-id") : undefined;
    return id ? this.store.find(id) : undefined;
  }

  private boxItemUnder(e: PointerEvent, exclude: string): BoxItem | undefined {
    const item = this.itemAt(document.elementFromPoint(e.clientX, e.clientY));
    return item && isBoxItem(item) && item.id !== exclude ? item : undefined;
  }

  /**
   * A second finger turns whatever the first one started into a pinch (pan and zoom), undoing it first; further
   * fingers are ignored. While one pointer drives a gesture, presses of others (a palm during a Pencil stroke) are
   * ignored too. A touch on the text being edited is the browser's: iPadOS never reports its end, so counted as a
   * finger on the board it would turn the next one into a pinch that never ends.
   */
  private onPointerDown = (e: PointerEvent): void => {
    this.lastPressType = e.pointerType;
    const target = e.target as Element;
    if (this.text.editingId && !this.gesture && target.closest("[contenteditable]")) return;
    if (e.pointerType === "touch") this.touches.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    if (this.gesture instanceof Pinch || this.touches.size > 2) return;
    if (e.pointerType === "touch" && this.touches.size === 2) {
      this.startPinch();
      return;
    }
    if (this.gesture) return;
    this.finishEditing();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.pointerMoves.cancel();
    this.gesturePointer = e.pointerId;
    if (e.pointerType === "pen") this.pencilSeen = true;
    this.selectionBeforeGesture = this.store.selection;
    this.slop = dragThreshold(e.pointerType);
    this.press = {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      target: e.target,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    };
    const { store } = this;
    const item = this.itemAt(target);
    const handle = target.closest<SVGElement>("[data-handle]")?.dataset.handle;
    const units = isResizeHandle(handle) ? arrangeUnits(store.items, store.selection) : [];
    const bounds = boundsOf(units);
    const turned = handle === "rotate" ? arrangeUnits(store.items, store.selection)[0] : undefined;
    const kind = pressGesture({
      tool: this.tool,
      button: e.button,
      pointerType: e.pointerType,
      shift: e.shiftKey,
      spaceDown: this.spaceDown,
      onResizeHandle: isResizeHandle(handle) && bounds !== undefined,
      onRotateHandle: turned !== undefined,
      target: !item ? "none" : isLocked(item) ? "locked" : isBoxItem(item) ? "box" : "connector",
      pencilSeen: this.pencilSeen,
    });
    if (e.button === 0 || kind === "pan") e.preventDefault();
    if (!kind) return;
    const point = this.viewport.toWorld(e);
    const { host } = this;
    switch (kind) {
      case "pan":
        this.gesture = new Pan(host, e);
        return;
      case "touch-pan":
        this.gesture = new TouchPan(host, e, point, undefined, false);
        return;
      case "touch-pan-or-marquee":
        this.gesture = new TouchPan(host, e, point, item?.id, true);
        return;
      case "resize":
        if (bounds && isResizeHandle(handle)) this.gesture = new Resize(host, point, units, bounds, RESIZE_HANDLES[handle]);
        return;
      case "rotate":
        if (turned) this.gesture = new Turn(host, point, turned, turnTolerance(e.pointerType));
        return;
      case "marquee": {
        const additive = e.shiftKey || this.selectSeveral;
        const keep = additive ? store.selection : new Set<string>();
        if (!additive) store.select([]);
        this.gesture = new Marquee(host, point, keep, item?.id);
        return;
      }
      case "item":
        if (item) this.beginItemPress(e, point, item);
        return;
      case "ink":
        this.gesture = new Ink(host, point, this.inkColor, (items) => this.add(items));
        return;
      case "connect":
        if (item && isBoxItem(item)) {
          const look = { route: this.connectorRoute, ends: this.connectorEnds };
          this.gesture = new Connect(host, item, look, (at, exclude) => this.boxItemUnder(at, exclude), (items) => this.add(items));
        }
        return;
      case "create":
        if (isCreatableKind(this.tool)) this.gesture = new Create(host, this.tool, point, (created, origin, current) => this.finishCreate(created, origin, current));
        return;
    }
  };

  /** Selects the pressed item (or its group, or with Ctrl/⌘ only the item) per `pressItem`, then moves on drag. */
  private beginItemPress(e: PointerEvent, point: Point, item: Item): void {
    const { store } = this;
    const pressed = e.ctrlKey || e.metaKey ? [item.id] : [...expandGroups(store.items, [item.id])];
    const result = pressItem({
      selection: store.selection,
      pressed,
      additive: e.shiftKey || this.selectSeveral,
      selectSeveral: this.selectSeveral,
    });
    if (result.selection !== store.selection) store.select(result.selection);
    if (!result.move) return;
    const onLabel = item.kind === "connector" && e.target instanceof Element && e.target.closest(".connector-label");
    const place = onLabel && store.selection.size === 1 ? this.renderer.labelPlace(item.id) : undefined;
    if (place && !result.deselectOnTap) {
      const grab = { x: place.middle.x - point.x, y: place.middle.y - point.y };
      this.gesture = new LabelDrag(this.host, point, item.id, grab);
      return;
    }
    this.gesture = new Move(this.host, point, { collapseTo: result.collapseTo, deselectOnTap: result.deselectOnTap });
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    if (e.target instanceof Element && this.renderer.svg.contains(e.target)) this.lastPointer = this.viewport.toWorld(e);
    const { press } = this;
    if (press?.pointerId === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= this.slop)
      press.moved = true;
    if (this.gesture instanceof Pinch) {
      if (this.gesture.has(e.pointerId)) this.pointerMoves.push(e);
      return;
    }
    if (e.pointerId !== this.gesturePointer) return;
    this.gesture?.sample?.(e);
    if (this.gesture) this.pointerMoves.push(e);
  };

  private onPointerUp = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    if (this.gesture instanceof Pinch) {
      if (this.gesture.has(e.pointerId)) this.endGesture();
      return;
    }
    if (this.gesturePointer !== undefined && e.pointerId !== this.gesturePointer) return;
    this.pointerMoves.flush();
    const gesture = this.gesture;
    const press = this.press?.pointerId === e.pointerId ? this.press : undefined;
    this.endGesture();
    if (gesture) {
      gesture.finish();
      this.draw();
    }
    if (press && press.pointerType !== "mouse" && !press.moved) this.onTap(press, e);
  };

  /** Ends a pointer losing to the system (an edge swipe, an incoming call) as if the gesture had never started. */
  private onPointerCancel = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    if (this.gesture instanceof Pinch) {
      if (this.gesture.has(e.pointerId)) this.endGesture();
      return;
    }
    if (e.pointerId === this.gesturePointer) this.abortGesture();
  };

  /**
   * iPadOS may never report the end of a pointer, for example of a pinch begun while text is edited. Touch events still
   * tell how many fingers are down: if that is fewer than counted here, none of the count can be trusted.
   */
  private forgetLostTouches = (e: TouchEvent): void => {
    if (this.touches.size <= e.touches.length) return;
    const byTouch = this.gesturePointer !== undefined && this.touches.has(this.gesturePointer);
    this.touches.clear();
    if (this.gesture instanceof Pinch) this.endGesture();
    else if (byTouch) this.abortGesture();
  };

  /** Ends the current gesture; a drag keeps its last position. */
  private endGesture(): void {
    this.gesture?.stop?.();
    this.store.endDrag();
    this.pointerMoves.cancel();
    this.gesture = undefined;
    this.gesturePointer = undefined;
    this.press = undefined;
    this.overlay = {};
  }

  /** Drops the current gesture and undoes what it changed so far, selection included. */
  private abortGesture(): void {
    const gesture = this.gesture;
    this.store.cancelDrag();
    this.endGesture();
    if (!gesture) return;
    this.store.select(this.selectionBeforeGesture);
    this.draw();
  }

  /** Drops the current gesture on Escape. What was moved or resized stays selected; a selection frame gives back what was selected before. */
  private cancelGesture(): void {
    const { selection } = this.store;
    const selecting = this.gesture instanceof Marquee;
    this.abortGesture();
    if (!selecting) this.store.select(selection);
  }

  private startPinch(): void {
    this.abortGesture();
    this.lastTap = undefined;
    this.gesture = new Pinch(this.host, this.touches);
  }

  /**
   * A touch or Pencil press that did not move; two in quick succession act like a double-click, except in
   * "Select several", where every tap toggles an item.
   */
  private onTap(press: Press, e: PointerEvent): void {
    if (this.selectSeveral) return;
    const tap: Tap = { time: e.timeStamp, x: e.clientX, y: e.clientY, pointerType: press.pointerType };
    if (!isDoubleTap(this.lastTap, tap)) {
      this.lastTap = tap;
      return;
    }
    this.lastTap = undefined;
    this.lastDoubleTapAt = e.timeStamp;
    this.doubleClickAt(press.target, e);
  }

  private finishCreate(kind: CreatableKind, origin: Point, current: Point): void {
    const dragged = boxFromPoints(origin, current);
    const size = DEFAULT_SIZES[kind];
    const box =
      dragged.w * this.store.view.zoom < this.slop * 2 && dragged.h * this.store.view.zoom < this.slop * 2
        ? { x: origin.x - size.w / 2, y: origin.y - size.h / 2, ...size }
        : {
            ...dragged,
            w: Math.max(MIN_SIZE, dragged.w),
            h: Math.max(MIN_SIZE, dragged.h),
          };
    this.addAndEdit(createBoxItem(kind, box));
  }

  private addAndEdit(item: BoxItem): void {
    if (!this.add([item], item.kind === "frame" ? "back" : "front")) return;
    this.setTool("select");
    this.store.select([item.id]);
    if (item.kind !== "frame") this.text.start(item.id);
  }

  /**
   * A long press with a finger or pen opens the browser's context menu on Android (Save image, text selection) and
   * cancels the pointer; the board handles long presses itself. Right-click with a mouse keeps the browser's menu.
   */
  private onContextMenu = (e: MouseEvent): void => {
    if (this.lastPressType !== "mouse") e.preventDefault();
  };

  /**
   * Safari follows a tap with a simulated mouse press. After a double tap that started an edit it may land beside the
   * text and would take the focus, ending the edit at once. Real presses there have already ended it on `pointerdown`.
   */
  private onMouseDown = (e: MouseEvent): void => {
    if (this.text.editingId && !(e.target as Element).closest("[contenteditable]")) e.preventDefault();
  };

  /** Ignored right after a double tap, in case the browser also turns that into a `dblclick`. */
  private onDoubleClick = (e: MouseEvent): void => {
    if (e.timeStamp - this.lastDoubleTapAt < DOUBLE_TAP_ECHO_MS) return;
    this.doubleClickAt(e.target, e);
  };

  /**
   * Edits the text or label under the pointer, or adds a sticky note on empty canvas or a frame's body. A handle
   * stands for the selected item: the first tap of two selects a small item, whose handles then cover most of it.
   */
  private doubleClickAt(target: EventTarget | null, at: { clientX: number; clientY: number }): void {
    if (this.tool !== "select") return;
    const onHandle = target instanceof Element && target.closest("[data-handle]") !== null;
    if (onHandle && this.store.selection.size !== 1) return;
    const item = onHandle ? this.store.find([...this.store.selection][0]) : this.itemAt(target);
    const onFrameBody = item?.kind === "frame" && target instanceof Element && !target.closest("foreignObject");
    if (!item || onFrameBody) {
      const point = this.viewport.toWorld(at);
      this.finishCreate("sticky", point, point);
    } else if (isEditable(item) && !this.store.covered.has(item.id)) {
      this.store.select([item.id]);
      const isNewLabel = item.kind === "connector" && !item.label;
      this.text.start(item.id, isNewLabel ? labelAtPoint(this.renderer, item.id, this.viewport.toWorld(at), SNAP_DISTANCE / this.store.view.zoom) : undefined);
    }
  }

  /** Selects every unlocked item. */
  selectAll(): void {
    this.store.select(this.store.items.filter((item) => !isLocked(item)).map((item) => item.id));
  }

  private stops(): Stop[] {
    const { items, concealed, covered } = this.store;
    return boardStops(items, new Set([...concealed, ...covered]));
  }

  /** Selects `stop`, brings it into view and has it read out; the focus is on the board from then on. */
  private goToStop(stops: Stop[], stop: Stop): void {
    const { store, renderer } = this;
    renderer.svg.focus({ preventScroll: true });
    store.select(stop.items.map((item) => item.id));
    this.viewport.bringIntoView(stop.box);
    this.spoken.emit(describeStop(stops, stop, store.items));
  }

  /** Selects the next item, or with `back` the one before; false at the end, where the browser moves the focus on. */
  private step(back: boolean): boolean {
    const stops = this.stops();
    const stop = nextStop(stops, this.store.selection, back);
    if (stop) this.goToStop(stops, stop);
    return stop !== undefined;
  }

  /** Selects the first item in view, for someone who came to the board with the keyboard. */
  private enterBoard(): void {
    const stops = this.stops();
    const stop = firstStop(stops, this.viewport.visibleWorldBox());
    if (stop) this.goToStop(stops, stop);
  }

  /** What has the focus, as far as key presses depend on it. */
  private focusPlace(): KeyPress["focus"] {
    const { activeElement } = document;
    if (activeElement === this.renderer.svg) return "board";
    return activeElement === null || activeElement === document.body ? "page" : "control";
  }

  /** Starts editing the text or label of the one selected item, if it has one and is not locked. */
  editSelection(): void {
    if (this.store.selection.size === 1) this.text.start([...this.store.selection][0]);
  }

  /** Whether `editSelection` would edit something. */
  canEditSelection(): boolean {
    if (this.store.selection.size !== 1) return false;
    const item = this.store.find([...this.store.selection][0]);
    return item !== undefined && isEditable(item);
  }

  /** Ends text editing, if any, and commits the edited text as one undo step. */
  finishEditing(): void {
    this.text.finish();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (isTypingTarget(e.target) || document.querySelector("dialog[open]")) return;
    const key = e.key.toLowerCase();
    if ((key === "enter" || key === " ") && e.target instanceof HTMLButtonElement) return;
    if (key === " ") {
      this.spaceDown = true;
      this.renderer.svg.classList.add("panning");
      e.preventDefault();
      return;
    }
    const command = keyCommand({
      key: e.key,
      code: e.code,
      shift: e.shiftKey,
      mod: e.metaKey || e.ctrlKey,
      alt: e.altKey,
      selected: this.store.selection.size,
      focus: this.focusPlace(),
    });
    if (!command) return;
    if (command.type === "step") {
      if (this.gesture || this.step(command.back)) e.preventDefault();
      return;
    }
    e.preventDefault();
    this.run(command);
  };

  private run(command: Exclude<KeyCommand, { type: "step" }>): void {
    const { store } = this;
    switch (command.type) {
      case "undo":
        return store.undo();
      case "redo":
        return store.redo();
      case "selectAll":
        return this.selectAll();
      case "toggleLock":
        return this.toggleLockSelection();
      case "group":
        return this.groupSelection();
      case "ungroup":
        return this.ungroupSelection();
      case "duplicate":
        return this.duplicateSelection();
      case "zoom":
        return this.viewport.zoomBy(command.factor);
      case "resetZoom":
        return this.viewport.resetZoom();
      case "fit":
        return this.viewport.fitToContent();
      case "fontSize":
        return this.setItemOption({ fontSizeStep: command.step });
      case "format":
        return this.toggleFormat(command.format);
      case "delete":
        return this.deleteSelection();
      case "cancel":
        if (this.gesture) return this.cancelGesture();
        this.setSelectSeveral(false);
        store.select([]);
        return this.setTool("select");
      case "edit":
        return this.editSelection();
      case "enter":
        return this.enterBoard();
      case "bar":
        return this.barWanted.emit();
      case "nudge":
        return store.commit(
          moveItems(store.items, withFrameContents(store.items, this.editableSelection()), command.dx, command.dy),
        );
      case "arrange":
        return this.arrangeSelection(command.action);
      case "front":
        return this.bringSelectionToFront();
      case "back":
        return this.sendSelectionToBack();
      case "tool":
        return this.setTool(command.tool);
    }
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === " ") this.releaseSpace();
  };

  /** Also runs when the window loses focus, since the key-up of a Space held during app switching never arrives. */
  private releaseSpace = (): void => {
    this.spaceDown = false;
    this.renderer.svg.classList.remove("panning");
  };

  /** Copies the selection with the async Clipboard API, for touch screens without a copy shortcut. */
  copySelection(): Promise<void> {
    return this.clipboard.copySelection();
  }

  /** Pastes Tafel items, an image or text from the async Clipboard API into the middle of the view. */
  pasteFromClipboard(): Promise<void> {
    return this.clipboard.pasteFromClipboard();
  }

  private onDrop = (e: DragEvent): void => {
    e.preventDefault();
    void this.insertImages([...(e.dataTransfer?.files ?? [])], this.viewport.toWorld(e));
  };

  private insertCopies(source: Item[], dx: number, dy: number): void {
    this.addAndSelect(cloneItems(source, dx, dy));
  }
}
