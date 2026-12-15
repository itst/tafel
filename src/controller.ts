import {
  boundsOf,
  center,
  boxFromPoints,
  clamp,
  containsBox,
  createBoxItem,
  createConnector,
  DEFAULT_SIZES,
  FILL_KINDS,
  frameBox,
  hasText,
  INK_COLORS,
  hasFontSize,
  isBoxItem,
  isCreatableKind,
  isLocked,
  keepsAspect,
  MIN_SIZE,
  newId,
  STROKE_KINDS,
  type Box,
  type BoxItem,
  type ConnectorEnds,
  type ConnectorRoute,
  type CreatableKind,
  type Format,
  type InkItem,
  type Item,
  type Point,
  type Tool,
  type View,
  stepFontSize,
} from "./model";
import {
  bringToFront,
  changedBoxes,
  cloneItems,
  extractSubset,
  moveItems,
  removeItems,
  sendToBack,
  updateItems,
  withFrameContents,
} from "./ops";
import { expandGroups, groupItems, lockGroupState, setLocked, ungroupItems, unlockedIds } from "./groups";
import { latestPerFrame } from "./frameBatch";
import { Listeners } from "./listeners";
import { outerBox, snapTurn, turnedAngle, turnTolerance, withAngle } from "./rotation";
import { pathFromPoints, type Overlay, type Renderer } from "./render";
import { nearestFraction, pointAtFraction } from "./route";
import { importImage } from "./images";
import { MAX_BOARD_BYTES, MAX_BOARD_ITEMS } from "../shared/protocol";
import { withinBoardLimits } from "./sanitize";
import {
  alignItems,
  arrangeGrid,
  arrangeUnits,
  distributeItems,
  makeSameSize,
  scaleItems,
  type ArrangeAction,
} from "./arrange";
import {
  isCorner,
  isResizeHandle,
  RESIZE_HANDLES,
  resizeBox,
  resizeTurned,
  resizeKeepingAspect,
  snapBox,
  type ResizeEdges,
} from "./snap";
import type { Store } from "./store";
import {
  addStrokePoint,
  dragThreshold,
  isDoubleTap,
  LONG_PRESS_MS,
  pinchView,
  type Tap,
} from "./touch";
import { ClipboardCommands } from "./clipboardCommands";
import { fitArea, fitView, MIN_FIT_WIDTH, NO_INSETS, type Insets } from "./fit";
import { classifyImageFiles, placeImages, reencodeNotices } from "./imageImport";
import { isTypingTarget, keyCommand, type KeyCommand } from "./keys";
import { pressGesture, pressItem } from "./press";
import { TextEditor } from "./textEditor";
import { applyOption, optionsState, type ItemOption } from "./itemOptions";
import { t } from "./i18n";

export type ColorTarget = "fill" | "stroke";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;
const WHEEL_ZOOM_SPEED = 0.005;
const WHEEL_ZOOM_CLAMP = 50;
const PASTE_OFFSET = 24;
const INK_WIDTH = 3;
const SNAP_DISTANCE = 6;
const LONG_PRESS_CUE = 24;
/** Wheel `deltaY` px per line, for wheels that scroll by lines. */
const WHEEL_LINE_HEIGHT = 16;
/** How long after a double tap a `dblclick` is taken as the browser's echo of it and ignored. */
const DOUBLE_TAP_ECHO_MS = 1000;
/** Screen px between kept points of a pen stroke. */
const STROKE_MIN_STEP = 1;

type Gesture =
  | { type: "pan"; startX: number; startY: number; view: View }
  | {
      type: "touch-pan";
      startX: number;
      startY: number;
      view: View;
      origin: Point;
      moved: boolean;
      clickTarget?: string;
    }
  | { type: "pinch"; ids: [number, number]; from: [Point, Point]; view: View }
  | {
      type: "move";
      origin: Point;
      base: Item[];
      ids: ReadonlySet<string>;
      bounds?: Box;
      targets: Box[];
      moved: boolean;
      collapseTo?: string[];
      /** In "Select several", a tap on a selected item removes it; dragging it moves the selection. */
      deselectOnTap?: string[];
    }
  | {
      /** Dragging a connector's label along the connector; `grab` leads from the pointer to the label's middle. */
      type: "label";
      id: string;
      origin: Point;
      grab: Point;
      moved: boolean;
      labelAt?: number;
    }
  | {
      type: "resize";
      origin: Point;
      base: Item[];
      single?: BoxItem;
      ids: ReadonlySet<string>;
      bounds: Box;
      edges: ResizeEdges;
      targets: Box[];
      moved: boolean;
    }
  | {
      /** Turning one item with its round handle; `item` is as it was when the handle was grabbed at `origin`. */
      type: "rotate";
      item: BoxItem;
      origin: Point;
      tolerance: number;
      moved: boolean;
    }
  | {
      type: "marquee";
      origin: Point;
      keep: ReadonlySet<string>;
      clickTarget?: string;
    }
  | { type: "create"; kind: CreatableKind; origin: Point; current: Point }
  | { type: "ink"; points: Point[] }
  | { type: "connect"; from: BoxItem; target?: BoxItem };

type GestureOf<T extends Gesture["type"]> = Extract<Gesture, { type: T }>;

/** WebKit's non-standard event for trackpad pinches (and two-finger touches) in Safari. */
type SafariGestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };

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

const boxesExcept = (items: Item[], excluded: ReadonlySet<string>): Box[] =>
  items.filter((item): item is BoxItem => isBoxItem(item) && !excluded.has(item.id)).map(outerBox);

/** Translates pointer, keyboard, wheel and clipboard input into store changes. */
export class Controller {
  tool: Tool = "select";
  inkColor = INK_COLORS[0];
  connectorRoute: ConnectorRoute = "straight";
  connectorEnds: ConnectorEnds = "end";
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
  private longPress?: ReturnType<typeof setTimeout>;
  private trackpadPinch?: { zoom: number };
  private coveredEdges: () => Insets = () => NO_INSETS;
  /** The kind of pointer that last pressed the canvas. */
  private lastPressType = "mouse";
  /** Set once an Apple Pencil (or other pen) touches the canvas; from then on fingers pan in the pen tool. */
  private pencilSeen = false;
  private readonly toolChanges = new Listeners<[Tool]>();
  private readonly selectSeveralChanges = new Listeners<[boolean]>();
  /** Touch replacement for Shift-click: while on, a tap adds an item to the selection or removes it. */
  private selectSeveral = false;
  private readonly notices = new Listeners<[string]>();
  /**
   * Pointer moves during a gesture are applied at most once per frame, so a drag writes one document change per frame.
   * Pen strokes record every move as it arrives (`onPointerMove`); only redrawing the draft waits for the frame.
   */
  private readonly pointerMoves = latestPerFrame((e: PointerEvent) => this.applyPointerMove(e));
  private readonly text: TextEditor;
  private readonly clipboard: ClipboardCommands;

  constructor(
    private readonly store: Store,
    private readonly renderer: Renderer,
  ) {
    this.text = new TextEditor(store, renderer, (message) => this.notify(message));
    store.onConcealedSelection(() => this.notify(t("That area is hidden for now")));
    store.subscribe(() => {
      if (!store.allowsTool(this.tool)) this.setTool("select");
    });
    this.clipboard = new ClipboardCommands(store, {
      editableSelection: () => this.editableSelection(),
      deleteSelection: () => this.deleteSelection(),
      pastePoint: () => this.lastPointer ?? this.viewportCenter(),
      viewportCenter: () => this.viewportCenter(),
      insertCopies: (items, dx, dy) => this.insertCopies(items, dx, dy),
      insertImages: (files, at) => this.insertImages(files, at),
      addAndSelect: (items) => this.addAndSelect(items),
      notify: (message) => this.notify(message),
    });
    const svg = renderer.svg;
    svg.addEventListener("pointerdown", this.onPointerDown);
    svg.addEventListener("mousedown", this.onMouseDown);
    svg.addEventListener("dblclick", this.onDoubleClick);
    svg.addEventListener("contextmenu", this.onContextMenu);
    svg.addEventListener("wheel", this.onWheel, { passive: false });
    svg.addEventListener("dragover", (e) => e.preventDefault());
    svg.addEventListener("drop", this.onDrop);
    window.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("pointerup", this.onPointerUp);
    for (const type of ["touchstart", "touchend", "touchcancel"] as const)
      window.addEventListener(type, this.forgetLostTouches, { capture: true, passive: true });
    window.addEventListener("pointercancel", this.onPointerCancel);
    svg.addEventListener("gesturestart", this.onGestureStart);
    svg.addEventListener("gesturechange", this.onGestureChange);
    svg.addEventListener("gestureend", this.onGestureEnd);
    document.addEventListener("gesturestart", (e) => e.preventDefault());
    document.addEventListener("wheel", this.keepPageZoom, { capture: true, passive: false });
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

  zoomBy(factor: number): void {
    const { clientWidth, clientHeight } = this.renderer.svg;
    this.zoomAt({ x: clientWidth / 2, y: clientHeight / 2 }, factor);
  }

  resetZoom(): void {
    this.zoomBy(1 / this.store.view.zoom);
  }

  fitToContent(): void {
    const bounds = boundsOf(
      this.store.items.filter(isBoxItem).map((item) => (item.kind === "frame" ? frameBox(item) : item)),
    );
    if (!bounds) {
      this.store.setView({ x: 0, y: 0, zoom: 1 });
      return;
    }
    this.fitBox(bounds, 1.5);
  }

  /** Tells fitting which canvas edges floating controls cover, measured when a fit happens. */
  setCoveredEdges(measure: () => Insets): void {
    this.coveredEdges = measure;
  }

  /**
   * Fits `box` into the canvas, clear of the controls floating over it and of a side panel `insetRight` screen px
   * wide, zoomed to at most `maxZoom` (see `fitArea` for narrow screens) and at least `minZoom`: a box too large for
   * that is shown from its top left.
   */
  fitBox(box: Box, maxZoom: number, insetRight = 0, minZoom = MIN_ZOOM): void {
    const { clientWidth, clientHeight } = this.renderer.svg;
    const area = fitArea(clientWidth, clientHeight, this.coveredEdges(), insetRight);
    if (area.w <= 0 || area.h <= 0) return;
    this.store.setView(fitView(box, area, minZoom, maxZoom));
  }

  /** The board area, in world coordinates, shown in the canvas left of `insetRight` screen px (see `fitBox`). */
  visibleWorldBox(insetRight = 0): Box {
    const { x, y, zoom } = this.store.view;
    const full = this.renderer.svg.clientWidth;
    const width = full - insetRight >= MIN_FIT_WIDTH ? full - insetRight : full;
    return { x: -x / zoom, y: -y / zoom, w: width / zoom, h: this.renderer.svg.clientHeight / zoom };
  }

  applyColor(color: string, target: ColorTarget): void {
    if (target === "stroke") this.inkColor = color;
    const kinds = target === "fill" ? FILL_KINDS : STROKE_KINDS;
    this.store.commit(
      updateItems(this.store.items, this.editableSelection(), (item) =>
        kinds.has(item.kind) && item.kind !== "image" ? { ...item, color } : item,
      ),
    );
  }

  /** Sets the route for new connectors and gives it to every selected unlocked connector, as one undo step. */
  setConnectorRoute(route: ConnectorRoute): void {
    this.connectorRoute = route;
    const { store } = this;
    const ids = this.editableSelection();
    const next = updateItems(store.items, ids, (item) => {
      if (item.kind !== "connector" || (item.route ?? "straight") === route) return item;
      const { route: _previous, ...rest } = item;
      return route === "straight" ? rest : { ...rest, route };
    });
    store.commit(next);
    this.toolChanges.emit(this.tool);
  }

  /** Applies an item option (see `applyOption`) to the editable selection as one undo step; arrowheads also become those of new connectors. */
  setItemOption(option: ItemOption): void {
    if (typeof option === "object" && "ends" in option) this.connectorEnds = option.ends;
    const { store } = this;
    const next = updateItems(store.items, this.editableSelection(), (item) => applyOption(item, option));
    store.commit(next);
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

  /** Steps the font size of every selected note, text and shape one size up or down, as one undo step. */
  stepSelectionFontSize(step: 1 | -1): void {
    const { store } = this;
    const ids = this.editableSelection();
    if (!store.items.some((item) => ids.has(item.id) && hasFontSize(item))) return;
    store.commit(
      updateItems(store.items, ids, (item) =>
        hasFontSize(item) ? { ...item, fontSize: stepFontSize(item.fontSize, step) } : item,
      ),
    );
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

  duplicateSelection(): void {
    this.insertCopies(extractSubset(this.store.items, this.store.selection), PASTE_OFFSET, PASTE_OFFSET);
  }

  /**
   * Adds image files up to 4 MB: simple SVGs as icons, everything else re-encoded as clean PNG/JPEG without metadata.
   * Skipped files are reported via `onNotice`, all at once so that they share a toast.
   */
  async insertImages(files: File[], at: Point = this.viewportCenter()): Promise<void> {
    const { accepted, notices } = classifyImageFiles(files);
    const results = await Promise.allSettled(accepted.map((file) => importImage(file)));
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

  /** Adds items in front of (or, for frames, behind) the rest, unless the board would exceed its limits. */
  private add(items: Item[], position: "front" | "back" = "front"): boolean {
    if (items.length === 0) return false;
    const next = position === "back" ? [...items, ...this.store.items] : [...this.store.items, ...items];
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

  toWorld(e: { clientX: number; clientY: number }): Point {
    const rect = this.renderer.svg.getBoundingClientRect();
    const { x, y, zoom } = this.store.view;
    return {
      x: (e.clientX - rect.left - x) / zoom,
      y: (e.clientY - rect.top - y) / zoom,
    };
  }

  private viewportCenter(): Point {
    const rect = this.renderer.svg.getBoundingClientRect();
    return this.toWorld({
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    });
  }

  private zoomAt(screen: Point, factor: number): void {
    const view = this.store.view;
    const zoom = clamp(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    const ratio = zoom / view.zoom;
    this.store.setView({
      x: screen.x - (screen.x - view.x) * ratio,
      y: screen.y - (screen.y - view.y) * ratio,
      zoom,
    });
  }

  private itemAt(target: EventTarget | null): Item | undefined {
    const id = target instanceof Element ? target.closest("[data-id]")?.getAttribute("data-id") : undefined;
    return id ? this.store.find(id) : undefined;
  }

  private boxItemUnder(e: PointerEvent, exclude: string): BoxItem | undefined {
    const item = this.itemAt(document.elementFromPoint(e.clientX, e.clientY));
    return item && isBoxItem(item) && item.id !== exclude ? item : undefined;
  }

  /** Client coordinates relative to the canvas. */
  private toCanvas(p: { clientX: number; clientY: number }): Point {
    const rect = this.renderer.svg.getBoundingClientRect();
    return { x: p.clientX - rect.left, y: p.clientY - rect.top };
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
    if (this.gesture?.type === "pinch" || this.touches.size > 2) return;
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
    const point = this.toWorld(e);
    const screen = { startX: e.clientX, startY: e.clientY, view: store.view };
    switch (kind) {
      case "pan":
        this.gesture = { type: "pan", ...screen };
        return;
      case "touch-pan":
        this.gesture = { type: "touch-pan", ...screen, origin: point, moved: false };
        return;
      case "touch-pan-or-marquee":
        this.gesture = { type: "touch-pan", ...screen, origin: point, moved: false, clickTarget: item?.id };
        this.longPress = setTimeout(() => this.startTouchMarquee(), LONG_PRESS_MS);
        return;
      case "resize":
        if (bounds && isResizeHandle(handle)) this.beginResize(point, units, bounds, RESIZE_HANDLES[handle]);
        return;
      case "rotate":
        if (turned) this.gesture = { type: "rotate", item: turned, origin: point, tolerance: turnTolerance(e.pointerType), moved: false };
        return;
      case "marquee": {
        const additive = e.shiftKey || this.selectSeveral;
        const keep = additive ? store.selection : new Set<string>();
        if (!additive) store.select([]);
        this.gesture = { type: "marquee", origin: point, keep, clickTarget: item?.id };
        return;
      }
      case "item":
        if (item) this.beginItemPress(e, point, item);
        return;
      case "ink":
        this.gesture = { type: "ink", points: [point] };
        return;
      case "connect":
        if (item && isBoxItem(item)) this.gesture = { type: "connect", from: item };
        return;
      case "create":
        if (isCreatableKind(this.tool)) this.gesture = { type: "create", kind: this.tool, origin: point, current: point };
        return;
    }
  };

  /** Resizes the selection by `edges`: a single unit on its own, several scaled together with their frames' contents. */
  private beginResize(point: Point, units: BoxItem[], bounds: Box, edges: ResizeEdges): void {
    const { items, selection } = this.store;
    const single = units.length === 1 ? units[0] : undefined;
    const resized = single ? new Set([single.id]) : withFrameContents(items, new Set(units.map((unit) => unit.id)));
    this.gesture = {
      type: "resize",
      origin: point,
      base: items,
      single,
      ids: selection,
      bounds,
      edges,
      targets: boxesExcept(items, resized),
      moved: false,
    };
  }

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
      this.gesture = { type: "label", id: item.id, origin: point, grab, moved: false };
      return;
    }
    const ids = withFrameContents(store.items, unlockedIds(store.items, store.selection));
    this.gesture = {
      type: "move",
      origin: point,
      base: store.items,
      ids,
      bounds: boundsOf(store.items.filter((i): i is BoxItem => isBoxItem(i) && ids.has(i.id))),
      targets: boxesExcept(store.items, ids),
      moved: false,
      collapseTo: result.collapseTo,
      deselectOnTap: result.deselectOnTap,
    };
  }

  private onPointerMove = (e: PointerEvent): void => {
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    if (e.target instanceof Element && this.renderer.svg.contains(e.target)) this.lastPointer = this.toWorld(e);
    const { press } = this;
    if (press?.pointerId === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= this.slop)
      press.moved = true;
    if (this.gesture?.type === "pinch") {
      if (this.gesture.ids.includes(e.pointerId)) this.pointerMoves.push(e);
      return;
    }
    if (e.pointerId !== this.gesturePointer) return;
    if (this.gesture?.type === "ink") this.addInkSamples(this.gesture.points, e);
    if (this.gesture) this.pointerMoves.push(e);
  };

  /**
   * Adds every position the browser sampled since the last event (Apple Pencil reports up to 240 per second, but
   * events arrive once per frame), skipping points less than `STROKE_MIN_STEP` screen px apart.
   */
  private addInkSamples(points: Point[], e: PointerEvent): void {
    const coalesced = e.getCoalescedEvents?.() ?? [];
    const minStep = STROKE_MIN_STEP / this.store.view.zoom;
    for (const sample of coalesced.length > 0 ? coalesced : [e]) addStrokePoint(points, this.toWorld(sample), minStep);
  }

  private applyPointerMove(e: PointerEvent): void {
    const gesture = this.gesture;
    if (!gesture) return;
    switch (gesture.type) {
      case "pan":
        return this.store.setView({
          ...gesture.view,
          x: gesture.view.x + e.clientX - gesture.startX,
          y: gesture.view.y + e.clientY - gesture.startY,
        });
      case "touch-pan":
        return this.applyTouchPan(gesture, e);
      case "pinch":
        return this.applyPinch(gesture);
      case "move":
        return this.applyMove(gesture, e);
      case "label":
        return this.applyLabelMove(gesture, e);
      case "resize":
        return this.applyResize(gesture, e);
      case "rotate":
        return this.applyTurn(gesture, e);
      case "marquee":
        return this.applyMarquee(gesture, this.toWorld(e));
      case "create":
      case "ink":
      case "connect":
        this.overlay = this.draft(gesture, e);
        return this.draw();
    }
  }

  /** A finger pans once it has moved past the drag threshold, which also cancels the long press to a marquee. */
  private applyTouchPan(gesture: GestureOf<"touch-pan">, e: PointerEvent): void {
    const dx = e.clientX - gesture.startX;
    const dy = e.clientY - gesture.startY;
    if (!gesture.moved) {
      if (Math.hypot(dx, dy) < this.slop) return;
      gesture.moved = true;
      clearTimeout(this.longPress);
    }
    this.store.setView({ ...gesture.view, x: gesture.view.x + dx, y: gesture.view.y + dy });
  }

  private applyPinch(gesture: GestureOf<"pinch">): void {
    const [a, b] = gesture.ids.map((id) => this.touches.get(id));
    if (!a || !b) return;
    const to: [Point, Point] = [this.toCanvas(a), this.toCanvas(b)];
    this.store.setView(pinchView(gesture.view, gesture.from, to, MIN_ZOOM, MAX_ZOOM));
  }

  /**
   * How far a move, resize, turn or label drag has dragged, in world px; undefined while it stays within the drag threshold.
   */
  private dragDelta(gesture: GestureOf<"move" | "resize" | "rotate" | "label">, e: PointerEvent): Point | undefined {
    const point = this.toWorld(e);
    const delta = { x: point.x - gesture.origin.x, y: point.y - gesture.origin.y };
    if (!gesture.moved) {
      if (Math.hypot(delta.x, delta.y) * this.store.view.zoom < this.slop) return undefined;
      gesture.moved = true;
    }
    return delta;
  }

  /** World px within which edges snap; Alt turns snapping off. */
  private snapThreshold(e: PointerEvent): number {
    return e.altKey ? 0 : SNAP_DISTANCE / this.store.view.zoom;
  }

  private applyMove(gesture: GestureOf<"move">, e: PointerEvent): void {
    const delta = this.dragDelta(gesture, e);
    if (!delta) return;
    let { x: dx, y: dy } = delta;
    this.overlay = {};
    const { bounds } = gesture;
    if (bounds) {
      const moved = { ...bounds, x: bounds.x + dx, y: bounds.y + dy };
      const snapped = snapBox(moved, gesture.targets, this.snapThreshold(e), "move");
      dx = snapped.box.x - bounds.x;
      dy = snapped.box.y - bounds.y;
      this.overlay = { guides: snapped.guides, spacings: snapped.spacings };
    }
    this.store.dragTo(changedBoxes(gesture.base, moveItems(gesture.base, gesture.ids, dx, dy)));
  }

  private applyLabelMove(gesture: GestureOf<"label">, e: PointerEvent): void {
    if (!this.dragDelta(gesture, e)) return;
    const point = this.toWorld(e);
    gesture.labelAt = this.labelAtPoint(gesture.id, { x: point.x + gesture.grab.x, y: point.y + gesture.grab.y }, this.snapThreshold(e));
    this.renderer.previewLabel(gesture.id, gesture.labelAt);
  }

  /** The `labelAt` for a label of connector `id` put at `point`; undefined within `threshold` of its automatic position. */
  private labelAtPoint(id: string, point: Point, threshold: number): number | undefined {
    const place = this.renderer.labelPlace(id);
    if (!place) return undefined;
    const at = nearestFraction(place.points, point);
    const spot = pointAtFraction(place.points, at);
    const near = Math.hypot(spot.x - place.automatic.x, spot.y - place.automatic.y) < threshold;
    return near ? undefined : Math.round(at * 10_000) / 10_000;
  }

  /** Corners keep the aspect ratio of images, icons and of several items resized together. */
  private applyResize(gesture: GestureOf<"resize">, e: PointerEvent): void {
    const delta = this.dragDelta(gesture, e);
    if (!delta) return;
    const { single, bounds, edges, targets } = gesture;
    const threshold = this.snapThreshold(e);
    const keepAspect = isCorner(edges) && (!single || keepsAspect(single));
    if (single?.angle) return this.store.dragTo(new Map([[single.id, resizeTurned(single, edges, delta.x, delta.y, keepAspect)]]));
    const snapped = keepAspect
      ? resizeKeepingAspect(bounds, edges, delta.x, delta.y, targets, threshold)
      : snapBox(resizeBox(bounds, edges, delta.x, delta.y), targets, threshold, edges);
    const box = keepAspect ? snapped.box : resizeBox(snapped.box, edges, 0, 0);
    this.overlay = { guides: snapped.guides };
    this.store.dragTo(
      single ? new Map([[single.id, box]]) : changedBoxes(gesture.base, scaleItems(gesture.base, gesture.ids, bounds, box)),
    );
  }

  /** Turns the item with the pointer around its middle; Shift goes in even steps, Alt turns snapping off. */
  private applyTurn(gesture: GestureOf<"rotate">, e: PointerEvent): void {
    if (!this.dragDelta(gesture, e)) return;
    const { item, origin, tolerance } = gesture;
    const turned = turnedAngle(item.angle ?? 0, center(item), origin, this.toWorld(e));
    const { angle, snapped } = snapTurn(turned, { even: e.shiftKey, free: e.altKey, tolerance });
    this.overlay = { turn: { id: item.id, snapped } };
    this.store.turnTo(item.id, angle);
  }

  /** Dragging past the threshold turns a press on an item into a marquee rather than a click on it. */
  private applyMarquee(gesture: GestureOf<"marquee">, point: Point): void {
    const distance = Math.hypot(point.x - gesture.origin.x, point.y - gesture.origin.y);
    if (distance * this.store.view.zoom >= this.slop) gesture.clickTarget = undefined;
    const box = boxFromPoints(gesture.origin, point);
    this.overlay = { marquee: box };
    this.store.select([...gesture.keep, ...this.idsInside(box)]);
  }

  /** The preview of what a create, ink or connect gesture will add when it ends. */
  private draft(gesture: GestureOf<"create" | "ink" | "connect">, e: PointerEvent): Overlay {
    const point = this.toWorld(e);
    switch (gesture.type) {
      case "create":
        gesture.current = point;
        return { draftBox: { kind: gesture.kind, box: boxFromPoints(gesture.origin, point) } };
      case "ink":
        return { draftInk: { points: gesture.points, color: this.inkColor, width: INK_WIDTH } };
      case "connect":
        gesture.target = this.boxItemUnder(e, gesture.from.id);
        return { draftConnector: { from: gesture.from, to: point }, highlight: gesture.target };
    }
  }

  private onPointerUp = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    if (this.gesture?.type === "pinch") {
      if (this.gesture.ids.includes(e.pointerId)) this.endGesture();
      return;
    }
    if (this.gesturePointer !== undefined && e.pointerId !== this.gesturePointer) return;
    this.pointerMoves.flush();
    const gesture = this.gesture;
    const press = this.press?.pointerId === e.pointerId ? this.press : undefined;
    this.endGesture();
    if (gesture) this.finishGesture(gesture);
    if (press && press.pointerType !== "mouse" && !press.moved) this.onTap(press, e);
  };

  /** Ends a pointer losing to the system (an edge swipe, an incoming call) as if the gesture had never started. */
  private onPointerCancel = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    if (this.gesture?.type === "pinch") {
      if (this.gesture.ids.includes(e.pointerId)) this.endGesture();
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
    if (this.gesture?.type === "pinch") this.endGesture();
    else if (byTouch) this.abortGesture();
  };

  /** Ends the current gesture; a drag keeps its last position. */
  private endGesture(): void {
    if (this.gesture?.type === "label") this.renderer.endLabelPreview();
    this.store.endDrag();
    this.pointerMoves.cancel();
    clearTimeout(this.longPress);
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

  private startPinch(): void {
    const [[a, first], [b, second]] = [...this.touches];
    this.abortGesture();
    this.lastTap = undefined;
    this.gesture = {
      type: "pinch",
      ids: [a, b],
      from: [this.toCanvas(first), this.toCanvas(second)],
      view: this.store.view,
    };
  }

  /** A finger resting on empty canvas: dragging from here now selects, as a mouse drag would. */
  private startTouchMarquee(): void {
    const gesture = this.gesture;
    if (gesture?.type !== "touch-pan" || gesture.moved) return;
    const keep = this.selectSeveral ? this.store.selection : new Set<string>();
    if (!this.selectSeveral) this.store.select([]);
    this.gesture = { type: "marquee", origin: gesture.origin, keep };
    const cue = LONG_PRESS_CUE / this.store.view.zoom;
    this.overlay = { marquee: { x: gesture.origin.x - cue / 2, y: gesture.origin.y - cue / 2, w: cue, h: cue } };
    this.draw();
  }

  private toggleSelected(id: string): void {
    const next = new Set(this.store.selection);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.store.select(next);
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

  private finishGesture(gesture: Gesture): void {
    switch (gesture.type) {
      case "touch-pan":
        if (gesture.moved) break;
        if (!this.selectSeveral) this.store.select(gesture.clickTarget ? [gesture.clickTarget] : []);
        else if (gesture.clickTarget) this.toggleSelected(gesture.clickTarget);
        else this.setSelectSeveral(false);
        break;
      case "move":
        if (!gesture.moved && gesture.collapseTo) this.store.select(gesture.collapseTo);
        if (!gesture.moved && gesture.deselectOnTap) {
          const removed = new Set(gesture.deselectOnTap);
          this.store.select([...this.store.selection].filter((id) => !removed.has(id)));
        }
        break;
      case "label":
        if (gesture.moved) this.storeLabelAt(gesture.id, gesture.labelAt);
        break;
      case "marquee":
        if (gesture.clickTarget) {
          this.store.select(gesture.keep);
          this.toggleSelected(gesture.clickTarget);
        }
        break;
      case "create":
        this.finishCreate(gesture.kind, gesture.origin, gesture.current);
        break;
      case "ink":
        this.finishInk(gesture.points);
        break;
      case "connect":
        if (gesture.target) this.add([createConnector(gesture.from.id, gesture.target.id, this.connectorRoute, this.connectorEnds)]);
        break;
    }
    this.draw();
  }

  private storeLabelAt(id: string, labelAt: number | undefined): void {
    const item = this.store.find(id);
    if (item?.kind !== "connector" || isLocked(item) || item.labelAt === labelAt) return;
    const { labelAt: _previous, ...rest } = item;
    this.store.commit(updateItems(this.store.items, new Set([id]), () => (labelAt === undefined ? rest : { ...rest, labelAt })));
  }

  /** Unlocked box items fully inside `box`, their whole groups, and connectors between selected items. */
  private idsInside(box: Box): string[] {
    const contained = this.store.items
      .filter((item) => isBoxItem(item) && !isLocked(item) && containsBox(box, item))
      .map((item) => item.id);
    const inside = unlockedIds(this.store.items, expandGroups(this.store.items, contained));
    for (const item of this.store.items) {
      if (item.kind === "connector" && !isLocked(item) && inside.has(item.from) && inside.has(item.to))
        inside.add(item.id);
    }
    return [...inside];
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
    if (this.store.wouldConceal(item)) return this.notify(t("That area is hidden for now"));
    if (!this.add([item], item.kind === "frame" ? "back" : "front")) return;
    this.setTool("select");
    this.store.select([item.id]);
    if (item.kind !== "frame") this.text.start(item.id);
  }

  private finishInk(points: Point[]): void {
    const padding = INK_WIDTH;
    const bounds = boundsOf(points.map((p) => ({ ...p, w: 0, h: 0 })))!;
    const x = bounds.x - padding;
    const y = bounds.y - padding;
    const w = bounds.w + padding * 2;
    const h = bounds.h + padding * 2;
    const ink: InkItem = {
      id: newId(),
      kind: "ink",
      x,
      y,
      w,
      h,
      vw: w,
      vh: h,
      path: pathFromPoints(points.map((p) => ({ x: p.x - x, y: p.y - y }))),
      color: this.inkColor,
      width: INK_WIDTH,
    };
    this.add([ink]);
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
      const point = this.toWorld(at);
      this.finishCreate("sticky", point, point);
    } else if (isEditable(item) && !this.store.covered.has(item.id)) {
      this.store.select([item.id]);
      const isNewLabel = item.kind === "connector" && !item.label;
      this.text.start(item.id, isNewLabel ? this.labelAtPoint(item.id, this.toWorld(at), SNAP_DISTANCE / this.store.view.zoom) : undefined);
    }
  }

  /** Selects every unlocked item. */
  selectAll(): void {
    this.store.select(this.store.items.filter((item) => !isLocked(item)).map((item) => item.id));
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

  /** Safari reports trackpad pinches as gesture events; fingers on the canvas are handled as pointers instead. */
  private onGestureStart = (e: Event): void => {
    e.preventDefault();
    if (this.touches.size === 0) this.trackpadPinch = { zoom: this.store.view.zoom };
  };

  private onGestureChange = (e: Event): void => {
    e.preventDefault();
    if (!this.trackpadPinch) return;
    const gesture = e as SafariGestureEvent;
    this.zoomAt(this.toCanvas(gesture), (this.trackpadPinch.zoom * gesture.scale) / this.store.view.zoom);
  };

  private onGestureEnd = (e: Event): void => {
    e.preventDefault();
    this.trackpadPinch = undefined;
  };

  /** Trackpad pinches and Ctrl/⌘ + scroll zoom the board; over toolbars and dialogs the browser would zoom the page. */
  private keepPageZoom = (e: WheelEvent): void => {
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? WHEEL_LINE_HEIGHT : 1;
    if (e.ctrlKey || e.metaKey) {
      if (this.trackpadPinch) return;
      const rect = this.renderer.svg.getBoundingClientRect();
      const delta = clamp(e.deltaY * unit, -WHEEL_ZOOM_CLAMP, WHEEL_ZOOM_CLAMP);
      this.zoomAt({ x: e.clientX - rect.left, y: e.clientY - rect.top }, Math.exp(-delta * WHEEL_ZOOM_SPEED));
      return;
    }
    const view = this.store.view;
    this.store.setView({
      ...view,
      x: view.x - e.deltaX * unit,
      y: view.y - e.deltaY * unit,
    });
  };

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
    });
    if (!command) return;
    e.preventDefault();
    this.run(command);
  };

  private run(command: KeyCommand): void {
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
        return this.zoomBy(command.factor);
      case "resetZoom":
        return this.resetZoom();
      case "fit":
        return this.fitToContent();
      case "fontSize":
        return this.stepSelectionFontSize(command.step);
      case "format":
        return this.toggleFormat(command.format);
      case "delete":
        return this.deleteSelection();
      case "cancel":
        this.endGesture();
        this.setSelectSeveral(false);
        store.select([]);
        return this.setTool("select");
      case "edit":
        return this.editSelection();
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
    void this.insertImages([...(e.dataTransfer?.files ?? [])], this.toWorld(e));
  };

  private insertCopies(source: Item[], dx: number, dy: number): void {
    this.addAndSelect(cloneItems(source, dx, dy));
  }
}
