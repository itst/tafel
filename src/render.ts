import { arrangeUnits } from "./arrange";
import { groupBounds } from "./groups";
import {
  boundsOf,
  center,
  containsBox,
  endsOf,
  fillOpacityOf,
  fontOf,
  servedFontOf,
  FRAME_TITLE_HEIGHT,
  intersects,
  isBoxItem,
  isLocked,
  isShapeKind,
  lineWidthOf,
  padded,
  routeOf,
  type Box,
  type BoxItem,
  type ConnectorItem,
  type CreatableKind,
  type FrameItem,
  type IconItem,
  type InkItem,
  type Item,
  type Placed,
  type Point,
  type ShapeItem,
  type TextBearingItem,
} from "./model";
import { drawLabel } from "./labelDom";
import { runsOf } from "./runs";
import { arrowHeads, drawnLine } from "./arrows";
import { lineJumps } from "./jumps";
import { nudgeLines } from "./nudge";
import { FRAME_CORNER_RADIUS, shapeGeometry } from "./shapes";
import { iconPaths } from "./svgIcon";
import { connectorGeometry, connectorLanes, LABEL_GAP, labelObstacles, labelSpot, type Lane, NO_LANE, outlineToward, pathData, pointAtFraction, ROUTE_PADDING, routeShapers } from "./route";
import { RESIZE_HANDLES, type Guide, type ResizeEdges, type ResizeHandle, type Spacing } from "./snap";
import type { Peer, Store } from "./store";
import { familyOf } from "./relayFonts";
import { ITEM_STYLES, STANDARD_FAMILY } from "./itemStyles";
import { canRotate, outerBox, rotatePoint } from "./rotation";
import { whenChanged } from "./memo";
import { fitFontSizes, sameFitInput } from "./textFit";
import { stepButtonForm } from "./nextStep";
import type { VoteResult } from "./voting";
import { t, tn } from "./i18n";

const SVG_NS = "http://www.w3.org/2000/svg";
const HANDLE_SIZE = 10;
/** Screen px of the invisible area around each handle that a finger can grab. */
const TOUCH_HANDLE_SIZE = 36;
/** Screen px between an item's top side and its rotate handle: clear of the resize handles and their touch areas. */
const ROTATE_HANDLE_DISTANCE = 28;
const TOUCH_ROTATE_HANDLE_DISTANCE = 40;
/** Screen px the angle is shown beyond the rotate handle, where the finger on the handle does not cover it. */
const TURN_LABEL_DISTANCE = 24;
const TOUCH_TURN_LABEL_DISTANCE = 48;
const MIN_SIDE_FOR_EDGE_HANDLE = 4 * HANDLE_SIZE;
const CURSOR_PATH = "M0 0L0 17L4.5 12.5L8 20L11 18.7L7.6 11.5L13.5 11.5Z";
const CURSOR_CHAR_WIDTH = 7.2;
const SPACING_TICK = 5;
const GROUP_PADDING = 6;
const LOCK_BADGE_SIZE = 16;
const LOCK_PATH = "M4 7V5a4 4 0 0 1 8 0v2M3 7h10v8H3z";

type Attrs = Record<string, string | number>;
type Layer = "frames" | "connectors" | "items" | "labels";
/**
 * `area` is set for routed connectors: a change to any box item touching it re-routes the connector. `labelEl` holds
 * a connector's label, which is drawn above the items, apart from its line in `el`. `points` is the line drawn: `base`,
 * its route on its own, moved apart from others by `nudgeLines` if it `nudges`.
 */
type RenderedNode = { el: SVGGElement; labelEl?: SVGGElement; item: Item; deps: BoxItem[]; area?: Box; lane?: Lane; base?: Point[]; nudges?: boolean; points?: Point[]; jumping?: boolean; labelSize?: LabelSize };
/** A connector label to place; `byHand` if someone put it somewhere. */
type LabelTarget = { id: string; node: RenderedNode; points: Point[]; size: LabelSize; byHand: boolean };
/** The size the label of a connector has with `html`, its text and formats; it depends on nothing else, so it is measured once for each. */
type LabelSize = { html: string; w: number; h: number };

const LABEL_BOX = { w: 200, h: 60 };
const labelBoxAt = (middle: Point): Point => ({ x: middle.x - LABEL_BOX.w / 2, y: middle.y - LABEL_BOX.h / 2 });
/** Notes and shapes smaller than this on a side get a label padding of an eighth of their shorter side instead of 12 px. */
const SMALL_ITEM_SIDE = 96;

/** What to show of voting: `round` puts a vote control on each votable item, on touch screens with − and + only on the `open` one; `result` puts a total badge on each voted item. */
export type VoteView = {
  round?: { votable: ReadonlySet<string>; own: Record<string, number>; left: number; open?: string };
  result?: VoteResult;
};

/** The button that copies a frame's stickies to the next step: on which frame it is, and how many it offers to copy. */
export type StepButton = { frame: string; count: number };

export type VoteBadge = { id: string; x: number; y: number; text: string };

/** One badge per existing box item with a positive total, anchored at the top right of the box around it. */
export function voteBadges(items: Item[], result: VoteResult): VoteBadge[] {
  const badges: VoteBadge[] = [];
  for (const item of items) {
    if (!isBoxItem(item) || !Object.hasOwn(result.totals, item.id)) continue;
    const total = result.totals[item.id];
    if (total > 0) {
      const { x, y, w } = outerBox(item);
      badges.push({ id: item.id, x: x + w, y, text: String(total) });
    }
  }
  return badges;
}

/** What of the open board is drawn. */
export type Drawable = Pick<Store, "items" | "view" | "selection" | "peers" | "concealed" | "covered" | "hiddenFrames">;

export type Overlay = {
  marquee?: Box;
  draftBox?: { kind: CreatableKind; box: Box };
  draftInk?: { points: Point[]; color: string; width: number };
  draftConnector?: { from: BoxItem; to: Point };
  highlight?: BoxItem;
  guides?: Guide[];
  spacings?: Spacing[];
  /** The item being turned; `snapped` while its angle is at a step. */
  turn?: { id: string; snapped: boolean };
};

/** The attributes that turn something drawn at the box of `placed` the way the item is turned. */
const turnOf = ({ x, y, w, h, angle }: Placed): Attrs => (angle ? { transform: `rotate(${angle} ${x + w / 2} ${y + h / 2})` } : {});

/** The attributes of a rectangle lying exactly on `placed`. */
const rectOf = (placed: Placed): Attrs => ({ x: placed.x, y: placed.y, width: placed.w, height: placed.h, ...turnOf(placed) });

/** Moves and turns the content of an item, which is drawn with its top left at 0,0. */
const placement = ({ x, y, w, h, angle }: Placed): string => `translate(${x} ${y})${angle ? ` rotate(${angle} ${w / 2} ${h / 2})` : ""}`;

const CURSORS = ["ns", "nesw", "ew", "nwse"];

/** The resize pointer that runs along the drag of the handle at `edges` when its item is turned by `angle`. */
function resizeCursor(edges: ResizeEdges, angle = 0): string {
  const [dx, dy] = [edges.x, edges.y].map((edge) => (edge === "start" ? -1 : edge === "end" ? 1 : 0));
  const degrees = (Math.atan2(dx, -dy) * 180) / Math.PI + angle;
  return CURSORS[((Math.round(degrees / 45) % 4) + 4) % 4];
}

export function svgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: Node[]
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  el.append(...children);
  return el;
}

const tenth = (n: number): number => Math.round(n * 10) / 10;

/** A smooth path through `points` (quadratic curves via midpoints), coordinates rounded to 0.1 to keep strokes small. */
export function pathFromPoints(points: Point[]): string {
  if (points.length === 0) return "";
  const [first, ...rest] = points;
  if (rest.length === 0) return `M${tenth(first.x)} ${tenth(first.y)}l0.01 0`;
  const segments = rest.map((p, i) => {
    const prev = points[i];
    return `Q${tenth(prev.x)} ${tenth(prev.y)} ${tenth((prev.x + p.x) / 2)} ${tenth((prev.y + p.y) / 2)}`;
  });
  const last = points[points.length - 1];
  return `M${tenth(first.x)} ${tenth(first.y)}${segments.join("")}L${tenth(last.x)} ${tenth(last.y)}`;
}

const layerOf = (item: Item): Exclude<Layer, "labels"> =>
  item.kind === "frame" ? "frames" : item.kind === "connector" ? "connectors" : "items";

const COVER_NOTE = t("Hidden for now");
const HIDDEN_NOTE = t("Hidden from participants");

/** `layer` (a copy) without the elements a guided person does not get to see, so their text is not in an export. */
function withoutConcealed(layer: SVGGElement): SVGGElement {
  for (const el of [...layer.querySelectorAll(".concealed")]) el.remove();
  return layer;
}

/** Renders the board as SVG, diffing items by object identity. */
export class Renderer {
  readonly svg: SVGSVGElement;
  private readonly world: SVGGElement;
  private readonly layers: Record<Layer, SVGGElement>;
  private readonly overlayLayer: SVGGElement;
  private readonly shaperLayer: SVGGElement;
  private readonly cursorLayer: SVGGElement;
  private readonly nodes = new Map<string, RenderedNode>();
  /** The item whose label is being edited. It keeps its label element when redrawn, since replacing it ends the edit. */
  editingId?: string;
  /** The box each connector label covers, as other labels avoid it, and whether someone put it there. */
  private readonly placedLabels = new Map<string, { box: Box; byHand: boolean }>();
  /** Where a label being dragged or added is shown before that is stored; `labelAt` undefined means placed automatically. */
  private labelPreview?: { id: string; labelAt: number | undefined };
  /** The routes that `nudgeConnectors` last worked on. */
  private nudgedRoutes: ReadonlySet<Point[]> = new Set();
  /** The lines of all connectors in z-order when jumps were last drawn. */
  private jumpedLines: Point[][] = [];
  /** The label group that `enlargeEditedLabel` scaled up, if any. */
  private enlarged?: SVGGElement;
  private zoom = 1;
  private items: Item[] = [];
  private votes: VoteView = {};
  private concealed: ReadonlySet<string> = new Set();
  /** Total badges of the result shown; part of the export. */
  /** Vote controls (add and remove per item); never exported. Listen for pointerdown here. */
  readonly voteControlLayer: SVGGElement;
  /** The totals of the shown result; a press on one asks for the ranking. */
  readonly voteResultLayer: SVGGElement;
  /** The button that copies a frame's stickies to the next step; never exported. Listen for clicks here. */
  readonly stepButtonLayer: SVGGElement;
  private stepButton?: StepButton;
  /** The width of a frame's title on the board, kept until the frame changes, since measuring makes the browser lay out the page. */
  private stepTitle?: { frame: Item; width: number };
  /**
   * The store and the controller replace items, selection, peers and the overlay instead of changing them, so a
   * pan, which changes none of them, redraws nothing but the transform.
   */
  private readonly drawItems = whenChanged((items: Item[]) => this.syncItems(items));
  private readonly drawOverlay = whenChanged(
    (items: Item[], selection: ReadonlySet<string>, overlay: Overlay, _zoom: number, coarse: boolean) =>
      this.renderOverlay(items, selection, overlay, coarse),
  );
  private readonly drawShapers = whenChanged((items: Item[], selection: ReadonlySet<string>, concealed: ReadonlySet<string>) =>
    this.renderShapers(items, selection, concealed),
  );
  private readonly drawSession = whenChanged(
    (_items: Item[], concealed: ReadonlySet<string>, covered: ReadonlySet<string>, hidden: ReadonlySet<string>) =>
      this.markSession(concealed, covered, hidden),
  );
  private readonly drawVotes = whenChanged((items: Item[], _zoom: number, coarse: boolean) => this.renderVotes(items, coarse));
  private readonly drawStepButton = whenChanged((items: Item[], button: StepButton | undefined, zoom: number, coarse: boolean) =>
    this.renderStepButton(items, button, zoom, coarse),
  );
  private readonly drawCursors = whenChanged((peers: Peer[], _zoom: number) => this.renderCursors(peers));

  constructor(host: HTMLElement) {
    this.layers = {
      frames: svgElement("g"),
      connectors: svgElement("g"),
      items: svgElement("g"),
      labels: svgElement("g"),
    };
    this.overlayLayer = svgElement("g", { class: "overlay" });
    this.shaperLayer = svgElement("g", { class: "overlay" });
    this.cursorLayer = svgElement("g", { class: "cursors" });
    this.voteResultLayer = svgElement("g", { class: "vote-results" });
    this.voteControlLayer = svgElement("g", { class: "vote-controls" });
    this.stepButtonLayer = svgElement("g", { class: "step-buttons" });
    this.world = svgElement(
      "g",
      {},
      this.layers.frames,
      this.layers.connectors,
      this.layers.items,
      this.layers.labels,
      this.voteResultLayer,
      this.shaperLayer,
      this.overlayLayer,
      this.cursorLayer,
      this.voteControlLayer,
      this.stepButtonLayer,
    );
    const style = svgElement("style");
    style.textContent = ITEM_STYLES;
    this.svg = svgElement("svg", { class: "canvas" }, style, this.world);
    host.append(this.svg);
  }

  render(store: Drawable, overlay: Overlay): void {
    const { items, view, selection } = store;
    this.zoom = view.zoom;
    this.world.setAttribute("transform", `translate(${view.x} ${view.y}) scale(${view.zoom})`);
    this.svg.style.backgroundSize = `${24 * view.zoom}px ${24 * view.zoom}px`;
    this.svg.style.backgroundPosition = `${view.x}px ${view.y}px`;
    this.items = items;
    this.drawItems(items);
    this.drawSession(items, store.concealed, store.covered, store.hiddenFrames);
    this.enlargeEditedLabel();
    this.drawShapers(items, selection, store.concealed);
    const coarse = matchMedia("(pointer: coarse)").matches;
    this.drawVotes(items, view.zoom, coarse);
    this.drawOverlay(items, selection, overlay, view.zoom, coarse);
    this.drawCursors(store.peers, view.zoom);
    this.drawStepButton(items, this.stepButton, view.zoom, coarse);
  }

  /** Which frame has the button that copies its stickies to the next step; undefined for none. */
  setStepButton(button: StepButton | undefined): void {
    if (button?.frame === this.stepButton?.frame && button?.count === this.stepButton?.count) return;
    this.stepButton = button;
    this.drawStepButton(this.items, button, this.zoom, matchMedia("(pointer: coarse)").matches);
  }

  private renderStepButton(items: Item[], button: StepButton | undefined, zoom: number, coarse: boolean): void {
    const frame = button && items.find((item): item is FrameItem => item.id === button.frame && item.kind === "frame");
    const label = button ? tn(button.count, "Copy 1 sticky →", "Copy {count} stickies →") : "";
    const width = stepButtonWidth(label);
    const form = frame && stepButtonForm(frame.w * zoom, this.titleWidth(frame) * zoom, width);
    this.stepButtonLayer.replaceChildren(...(frame && form ? [stepButton(frame, form === "full" ? label : "→", form === "full" ? width : undefined, zoom, coarse)] : []));
  }

  /** How wide the title of `frame` would be on the board if it were not cut off. */
  private titleWidth(frame: FrameItem): number {
    if (this.stepTitle?.frame === frame) return this.stepTitle.width;
    const label = this.labelOf(frame.id);
    const shown = label?.getBoundingClientRect().width ?? 0;
    const range = document.createRange();
    if (label) range.selectNodeContents(label);
    const width = label && shown > 0 ? (range.getBoundingClientRect().width / shown) * label.offsetWidth : 0;
    this.stepTitle = { frame, width };
    return width;
  }

  /** Shows the vote controls and result badges of `view`; items moving redraw them with the next `render`. */
  setVotes(view: VoteView): void {
    this.votes = view;
    this.renderVotes(this.items, matchMedia("(pointer: coarse)").matches);
  }

  /** The vote results of everything this person gets to see, on the board and in an export. */
  private resultBadges(items: Item[], zoom: number): SVGGElement[] {
    const { result } = this.votes;
    return result ? voteBadges(items, result).filter(({ id }) => !this.concealed.has(id)).map((badge) => badgeMarker(badge, zoom)) : [];
  }

  private renderVotes(items: Item[], coarse: boolean): void {
    const { round } = this.votes;
    this.voteResultLayer.replaceChildren(...this.resultBadges(items, this.zoom).map((badge) => pressable(badge, coarse)));
    const controls: SVGGElement[] = [];
    let opened: SVGGElement | undefined;
    if (round) {
      for (const item of items) {
        if (!isBoxItem(item) || !round.votable.has(item.id) || this.concealed.has(item.id)) continue;
        const own = Object.hasOwn(round.own, item.id) ? round.own[item.id] : 0;
        const open = round.open === item.id;
        const control = voteControl(item, own, round.left > 0, this.zoom, coarse, open);
        if (open) opened = control;
        else controls.push(control);
      }
      if (opened) controls.push(opened);
    }
    this.voteControlLayer.replaceChildren(...controls);
  }

  /**
   * Hides the items a guided person does not get to see, draws hidden frames as covers for them, and notes on a
   * hidden frame that it is hidden. Runs after every redraw of items, since a redrawn item gets a new element.
   */
  private markSession(concealed: ReadonlySet<string>, covered: ReadonlySet<string>, hidden: ReadonlySet<string>): void {
    const votesAffected = concealed !== this.concealed;
    this.concealed = concealed;
    for (const [id, { el, labelEl, item }] of this.nodes) {
      const conceal = concealed.has(id);
      el.classList.toggle("concealed", conceal);
      labelEl?.classList.toggle("concealed", conceal);
      if (item.kind !== "frame") continue;
      const cover = covered.has(id);
      el.classList.toggle("covered", cover);
      const text = cover ? COVER_NOTE : hidden.has(id) ? HIDDEN_NOTE : undefined;
      const existing = el.querySelector(".frame-note");
      if (text === undefined) {
        existing?.remove();
        continue;
      }
      const note = existing ?? el.appendChild(svgElement("text", { class: "frame-note" }));
      const place = cover ? { x: item.w / 2, y: item.h / 2, "text-anchor": "middle" } : { x: item.w - 10, y: 22, "text-anchor": "end" };
      for (const [name, value] of Object.entries(place)) note.setAttribute(name, String(value));
      if (note.textContent !== text) note.textContent = text;
    }
    if (votesAffected) this.renderVotes(this.items, matchMedia("(pointer: coarse)").matches);
  }

  /** The editable label of a box item or connector. */
  labelOf(id: string): HTMLElement | null {
    const node = this.nodes.get(id);
    return (node?.labelEl ?? node?.el)?.querySelector<HTMLElement>(".label") ?? null;
  }

  /** Fits the labels in a font of the relay again, once the browser has loaded one: until then they had another font. */
  refitServedFonts(): void {
    this.fitLabels([...this.nodes.values()].flatMap(({ item }) => (servedFontOf(item) === undefined ? [] : [item.id])));
  }

  /** `fonts` are `@font-face` rules to put into the image. */
  exportSvg(bounds: Box, fonts = ""): string {
    return this.exportSnapshot(bounds)(fonts);
  }

  /** Captures the current drawing before asynchronous font loading. */
  exportSnapshot(bounds: Box): (fonts?: string) => string {
    const style = svgElement("style");
    const content = svgElement(
      "g",
      {},
      ...(["frames", "connectors", "items", "labels"] as const).map((layer) => withoutConcealed(this.layers[layer].cloneNode(true) as SVGGElement)),
      svgElement(
        "g",
        { class: "vote-results" },
        ...this.resultBadges(this.items, 1),
      ),
    );
    const root = svgElement(
      "svg",
      {
        xmlns: SVG_NS,
        viewBox: `${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`,
        width: bounds.w,
        height: bounds.h,
      },
      style,
      svgElement("rect", { x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h, fill: "#ffffff" }),
      content,
    );
    return (fonts = "") => {
      style.textContent = fonts + ITEM_STYLES;
      return new XMLSerializer().serializeToString(root);
    };
  }

  private syncItems(items: Item[]): void {
    const byId = new Map(items.map((item) => [item.id, item]));
    const ordered: Record<Layer, SVGGElement[]> = { frames: [], connectors: [], items: [], labels: [] };
    const seen = new Set<string>();
    const rebuilt: string[] = [];
    const changed = this.changedBoxes(items, byId);
    const lanes = connectorLanes(items);
    const moved = (node: RenderedNode, lane: Lane): boolean => node.lane !== undefined && !sameLane(node.lane, lane);
    const rerouted = (node: RenderedNode): boolean =>
      node.area !== undefined && changed.some((box) => intersects(padded(box, ROUTE_PADDING), node.area!));
    for (const item of items) {
      const deps = item.kind === "connector" ? [byId.get(item.from), byId.get(item.to)] : [];
      if (!deps.every((d): d is BoxItem => d !== undefined && isBoxItem(d))) continue;
      let node = this.nodes.get(item.id);
      const lane = lanes.get(item.id) ?? NO_LANE;
      if (!node || node.item !== item || node.deps.some((dep, i) => dep !== deps[i]) || rerouted(node) || moved(node, lane)) {
        const previous = node;
        const previousSize = previous && this.fittedSize(item.id);
        const fresh: RenderedNode = item.kind === "connector" ? this.buildConnector(item, deps[0], deps[1], items, lane) : { el: this.build(item), item, deps };
        if (previous?.item.kind === item.kind && item.id === this.editingId) {
          if (previous.labelEl) {
            previous.el.remove();
            node = { ...fresh, labelEl: previous.labelEl };
          } else {
            patchBoxItem(previous.el, fresh.el);
            node = { ...fresh, el: previous.el };
          }
        } else {
          previous?.el.remove();
          previous?.labelEl?.remove();
          node = fresh;
        }
        node.labelSize = previous?.labelSize;
        this.nodes.set(item.id, node);
        const label = previousSize && sameFitInput(previous.item, item) ? this.labelOf(item.id) : null;
        if (label) label.style.fontSize = `${previousSize}px`;
        else rebuilt.push(item.id);
      }
      seen.add(item.id);
      ordered[layerOf(item)].push(node.el);
      if (node.labelEl) ordered.labels.push(node.labelEl);
    }
    for (const [id, node] of this.nodes) {
      if (seen.has(id)) continue;
      node.el.remove();
      node.labelEl?.remove();
      this.nodes.delete(id);
    }
    for (const layer of Object.keys(ordered) as Layer[]) {
      const parent = this.layers[layer];
      const editedNode = this.editingId === undefined ? undefined : this.nodes.get(this.editingId);
      const edited = editedNode?.labelEl ?? editedNode?.el;
      const fixed = edited ? ordered[layer].indexOf(edited) : -1;
      if (fixed >= 0) orderAround(ordered[layer], fixed);
      else
        ordered[layer].forEach((el, index) => {
          if (parent.children[index] !== el) parent.insertBefore(el, parent.children[index] ?? null);
        });
    }
    const redrawn = new Set([...rebuilt, ...this.nudgeConnectors(items, changed.length > 0)]);
    this.drawJumps(items);
    this.fitLabels(rebuilt);
    this.settleLabels(redrawn, changed);
  }

  /**
   * Separates connectors that run on top of each other and returns the ids of those whose line changed. Skipped while
   * every route and, as far as `boxesChanged` tells, every box is as before.
   */
  private nudgeConnectors(items: Item[], boxesChanged: boolean): string[] {
    const connectors = items.flatMap((item) => {
      const node = item.kind === "connector" ? this.nodes.get(item.id) : undefined;
      return item.kind === "connector" && node?.base && node.nudges ? [{ item, node, base: node.base }] : [];
    });
    const routes = new Set(connectors.map(({ base }) => base));
    if (!boxesChanged && routes.size === this.nudgedRoutes.size && [...routes].every((base) => this.nudgedRoutes.has(base))) return [];
    this.nudgedRoutes = routes;
    const nudged = nudgeLines(
      connectors.map(({ item, node, base }) => {
        const [from, to] = node.deps;
        return { id: item.id, points: base, from, to, ends: endsOf(item), routed: node.area !== undefined };
      }),
      items,
    );
    return connectors.flatMap(({ item, node }, index) => {
      const points = nudged[index];
      if (samePoints(points, node.points!)) return [];
      node.points = points;
      node.jumping = false;
      const line = drawnLine(points, endsOf(item), node.deps[0], node.deps[1]);
      const d = pathData(line, routeOf(item));
      node.el.querySelector(".connector-hit")!.setAttribute("d", d);
      node.el.querySelector(".connector-line")!.setAttribute("d", d);
      node.el.querySelector(".connector-arrows")!.setAttribute("d", arrowHeads(line, endsOf(item)));
      return [item.id];
    });
  }

  /** Redraws the lines of connectors whose jumps over others may have changed: any line was redrawn, removed or restacked. */
  private drawJumps(items: Item[]): void {
    const connectors = items.flatMap((item) => {
      const node = item.kind === "connector" ? this.nodes.get(item.id) : undefined;
      return item.kind === "connector" && node?.points ? [{ item, node, points: node.points }] : [];
    });
    const lines = connectors.map(({ points }) => points);
    if (lines.length === this.jumpedLines.length && lines.every((points, index) => points === this.jumpedLines[index])) return;
    this.jumpedLines = lines;
    const drawn = connectors.map(({ item, node, points }) => drawnLine(points, endsOf(item), node.deps[0], node.deps[1]));
    const jumps = lineJumps(connectors.map(({ item }, index) => ({ points: drawn[index], rounded: item.route === "rounded", ends: endsOf(item) })));
    connectors.forEach(({ item, node }, index) => {
      if (jumps[index].length === 0 && !node.jumping) return;
      node.jumping = jumps[index].length > 0;
      const line = node.el.querySelector(".connector-line")!;
      const d = pathData(drawn[index], routeOf(item), jumps[index]);
      if (line.getAttribute("d") !== d) line.setAttribute("d", d);
    });
  }

  /** The connector whose label someone here is typing or dragging. Other labels keep avoiding its last place until that ends. */
  private get heldLabel(): string | undefined {
    return this.editingId ?? this.labelPreview?.id;
  }

  /**
   * Places the labels of connectors `redrawn` and every label they, or the boxes `changed`, may push away or make room
   * for. Labels put somewhere by hand stay; the others follow in order of their ids, each avoiding those before it, so
   * every client gets the same result.
   */
  private settleLabels(redrawn: ReadonlySet<string>, changed: Box[] = []): void {
    const targets = new Map(this.items.flatMap(({ id, kind }) => {
      const target = kind === "connector" ? this.labelTarget(id) : undefined;
      return target ? [[id, target] as const] : [];
    }));
    const dirty = [...changed];
    for (const [id, { box }] of this.placedLabels) {
      if (targets.has(id) && !redrawn.has(id)) continue;
      dirty.push(box);
      if (!targets.has(id) || id !== this.heldLabel) this.placedLabels.delete(id);
    }
    const ordered = [...targets.values()].sort((a, b) => Number(b.byHand) - Number(a.byHand) || (a.id < b.id ? -1 : 1));
    for (const target of ordered) {
      const { id, points, size, byHand } = target;
      const line = boundsOf(points.map((p) => ({ ...p, w: 0, h: 0 })))!;
      const reach = { x: line.x - size.w / 2 - LABEL_GAP, y: line.y - size.h / 2 - LABEL_GAP, w: line.w + size.w + 2 * LABEL_GAP, h: line.h + size.h + 2 * LABEL_GAP };
      if (!redrawn.has(id) && !dirty.some((box) => intersects(box, reach))) continue;
      const box = this.placeLabel(target);
      if (id === this.heldLabel) continue;
      const before = this.placedLabels.get(id)?.box;
      this.placedLabels.set(id, { box, byHand });
      if (before && before.x === box.x && before.y === box.y && before.w === box.w && before.h === box.h) continue;
      dirty.push(box, ...(before ? [before] : []));
    }
  }

  /** What is needed to place the label of connector `id`, if it shows one. */
  private labelTarget(id: string): LabelTarget | undefined {
    const node = this.nodes.get(id);
    const label = this.labelOf(id);
    if (!node?.points || !label || (!label.textContent && id !== this.editingId)) return undefined;
    const byHand = (node.item as ConnectorItem).labelAt !== undefined;
    return { id, node, points: node.points, size: this.labelSize(node, label), byHand };
  }

  /** Moves a label to where it belongs along its line and returns the box it covers there. */
  private placeLabel({ id, node, points, size }: LabelTarget): Box {
    const { labelAt } = this.labelPreview?.id === id ? this.labelPreview : (node.item as ConnectorItem);
    const middle = labelAt === undefined ? this.automaticSpot(id, node, points, size) : pointAtFraction(points, labelAt);
    const box = node.labelEl!.querySelector(".connector-label-box")!;
    for (const [name, value] of Object.entries(labelBoxAt(middle))) box.setAttribute(name, String(value));
    return { x: middle.x - size.w / 2, y: middle.y - size.h / 2, w: size.w, h: size.h };
  }

  /** Where the label of connector `id` along `points` goes unless someone put it elsewhere. */
  private automaticSpot(id: string, node: RenderedNode, points: Point[], size: LabelSize): Point {
    const reach = padded(boundsOf(points.map((p) => ({ ...p, w: 0, h: 0 })))!, Math.max(size.w, size.h) + LABEL_GAP);
    const [from, to] = node.deps;
    const obstacles = labelObstacles(this.items, from, to).map(outerBox).filter((box) => intersects(box, reach));
    const labels: Box[] = [];
    for (const [other, { box, byHand }] of this.placedLabels) {
      if (other !== id && (byHand || other < id) && intersects(box, reach)) labels.push(box);
    }
    return labelSpot(points, node.lane ?? NO_LANE, size, obstacles, labels);
  }

  /** The line of connector `id`, the middle of its label and where that would be if placed automatically. */
  labelPlace(id: string): { points: Point[]; middle: Point; automatic: Point } | undefined {
    const node = this.nodes.get(id);
    const label = this.labelOf(id);
    if (!node?.labelEl || !node.points || !label) return undefined;
    const box = node.labelEl.querySelector(".connector-label-box")!;
    const middle = { x: Number(box.getAttribute("x")) + LABEL_BOX.w / 2, y: Number(box.getAttribute("y")) + LABEL_BOX.h / 2 };
    return { points: node.points, middle, automatic: this.automaticSpot(id, node, node.points, this.labelSize(node, label)) };
  }

  /** Shows the label of connector `id` at `labelAt` (undefined: placed automatically) without storing it, until `endLabelPreview`. */
  previewLabel(id: string, labelAt: number | undefined): void {
    this.labelPreview = { id, labelAt };
    const target = this.labelTarget(id);
    if (target) this.placeLabel(target);
  }

  /** Ends an edit of label `edited` or a `previewLabel`: puts the label where its item says and lets others make room. */
  endLabelPreview(edited?: string): void {
    const id = edited ?? this.labelPreview?.id;
    this.labelPreview = undefined;
    if (id !== undefined) this.settleLabels(new Set([id]));
  }

  /** Shows the connector label being edited at no less than its size at zoom 1, so it can be read on a zoomed-out board. */
  private enlargeEditedLabel(): void {
    this.enlarged?.removeAttribute("transform");
    const labelEl = this.editingId === undefined ? undefined : this.nodes.get(this.editingId)?.labelEl;
    this.enlarged = this.zoom < 1 ? labelEl : undefined;
    const box = this.enlarged?.querySelector(".connector-label-box");
    if (!box) return;
    const x = Number(box.getAttribute("x")) + LABEL_BOX.w / 2;
    const y = Number(box.getAttribute("y")) + LABEL_BOX.h / 2;
    this.enlarged!.setAttribute("transform", `translate(${x} ${y}) scale(${1 / this.zoom}) translate(${-x} ${-y})`);
  }

  /** Measures a connector's label unless its size with this content is known. */
  private labelSize(node: RenderedNode, label: HTMLElement): LabelSize {
    const html = label.innerHTML;
    if (node.labelSize?.html !== html) {
      const size = { html, w: label.offsetWidth, h: label.offsetHeight };
      if (size.w === 0) return size;
      node.labelSize = size;
    }
    return node.labelSize!;
  }

  /** Old and new boxes of box items added, removed or changed since the last render. */
  private changedBoxes(items: Item[], byId: Map<string, Item>): Box[] {
    const boxes: Box[] = [];
    for (const item of items) {
      const previous = this.nodes.get(item.id)?.item;
      if (previous === item) continue;
      if (isBoxItem(item)) boxes.push(outerBox(item));
      if (previous && isBoxItem(previous)) boxes.push(outerBox(previous));
    }
    for (const [id, node] of this.nodes) if (!byId.has(id) && isBoxItem(node.item)) boxes.push(outerBox(node.item));
    return boxes;
  }

  /** Shows the item's own text and formats after an edit that changed nothing: someone else may have changed it during the edit. */
  refreshLabel(id: string): void {
    this.enlargeEditedLabel();
    const item = this.nodes.get(id)?.item;
    const label = this.labelOf(id);
    if (!item || !label) return;
    const shown = document.createElement("div");
    fillLabel(shown, item);
    if (label.innerHTML === shown.innerHTML) return;
    fillLabel(label, item);
    this.fitLabel(id);
  }

  /** After a label's text changed: shrinks a sticky note's or shape's until it fits, moves a connector's clear of items and labels. */
  fitLabel(id: string): void {
    this.fitLabels([id]);
    if (id === this.heldLabel) {
      const target = this.labelTarget(id);
      if (target) this.placeLabel(target);
    } else this.settleLabels(new Set([id]));
    this.enlargeEditedLabel();
  }

  private fitLabels(ids: string[]): void {
    const targets = ids.flatMap((id) => {
      const item = this.nodes.get(id)?.item;
      const label = this.labelOf(id);
      return (item?.kind === "sticky" || item?.kind === "shape") && label ? [{ label, preferred: item.fontSize }] : [];
    });
    if (targets.length === 0) return;
    fitFontSizes(
      targets.map((target) => target.preferred),
      (index, size) => (targets[index].label.style.fontSize = `${size}px`),
      (index) => {
        const { label } = targets[index];
        return label.scrollHeight <= label.clientHeight + 1 && label.scrollWidth <= label.clientWidth + 1;
      },
    );
  }

  /** The font size a sticky note or shape is currently shown at, after fitting. */
  fittedSize(id: string): number | undefined {
    const item = this.nodes.get(id)?.item;
    if (item?.kind !== "sticky" && item?.kind !== "shape") return undefined;
    const size = parseFloat(this.labelOf(id)?.style.fontSize ?? "");
    return Number.isFinite(size) ? size : undefined;
  }

  private build(item: Exclude<Item, ConnectorItem>): SVGGElement {
    const g = svgElement("g", { "data-id": item.id, class: `item ${item.kind}`, transform: placement(item) });
    const size = { width: item.w, height: item.h };
    switch (item.kind) {
      case "sticky":
        g.append(svgElement("rect", { ...size, class: "sticky-body", fill: item.color }), this.textCell(item, size));
        break;
      case "shape":
        {
          const { label } = shapeGeometry(item.shape, item.w, item.h);
          g.append(...shapeBody(item), this.textCell(item, { x: label.x, y: label.y, width: label.w, height: label.h }));
        }
        break;
      case "text":
        g.append(this.textCell(item, size));
        break;
      case "frame":
        g.append(
          svgElement("rect", { ...size, rx: FRAME_CORNER_RADIUS, class: "frame-body", fill: item.color, "fill-opacity": fillOpacityOf(item), ...lineAttrs(item) }),
          this.textCell(item, { y: -FRAME_TITLE_HEIGHT, width: item.w, height: FRAME_TITLE_HEIGHT }),
        );
        break;
      case "ink":
        g.append(
          svgElement(
            "svg",
            { ...inkViewport(item), preserveAspectRatio: "none", overflow: "visible" },
            svgElement("path", { d: item.path, class: "ink-hit" }),
            svgElement("path", { d: item.path, class: "ink-line", stroke: item.color, "stroke-width": item.width }),
          ),
        );
        break;
      case "image":
        g.append(svgElement("image", { ...size, href: item.src, preserveAspectRatio: "none" }));
        break;
      case "icon":
        g.append(svgElement("rect", { ...size, class: "icon-hit" }), iconDrawing(item));
        break;
    }
    return g;
  }

  private textCell(item: TextBearingItem, attrs: Attrs): SVGForeignObjectElement {
    const label = document.createElement("div");
    label.className = "label";
    label.dir = "auto";
    fillLabel(label, item);
    if (item.kind !== "frame") {
      label.style.fontSize = `${item.fontSize}px`;
      const font = fontOf(item) ?? "standard";
      const named = servedFontOf(item);
      if (named !== undefined && font !== "hand") {
        label.classList.add("named");
        label.style.fontFamily = `${familyOf(named)}, ${STANDARD_FAMILY}`;
      } else if (font !== "standard") label.classList.add(font);
      if (item.kind === "text") label.style.color = item.color;
    }
    const cell = document.createElement("div");
    cell.className = "cell";
    const side = Math.min(Number(attrs.width), Number(attrs.height));
    if ((item.kind === "sticky" || item.kind === "shape") && side < SMALL_ITEM_SIDE) cell.style.padding = `${side / 8}px`;
    cell.append(label);
    return svgElement("foreignObject", attrs, cell);
  }

  private buildConnector(item: ConnectorItem, from: BoxItem, to: BoxItem, items: Item[], lane: Lane): RenderedNode {
    const route = routeOf(item);
    const ends = endsOf(item);
    const { points, label: middle, area, blocked } = connectorGeometry(route, from, to, items, lane, ends);
    const line = drawnLine(points, ends, from, to);
    const d = pathData(line, route);
    const label = document.createElement("div");
    label.className = "label connector-label";
    label.dir = "auto";
    fillLabel(label, item);
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.append(label);
    const box = svgElement(
      "foreignObject",
      { ...labelBoxAt(middle), width: LABEL_BOX.w, height: LABEL_BOX.h, class: "connector-label-box" },
      cell,
    );
    const el = svgElement(
      "g",
      { "data-id": item.id, class: "item connector" },
      svgElement("path", { d, class: "connector-hit" }),
      svgElement("path", { d, class: "connector-line", stroke: item.color }),
      svgElement("path", { d: arrowHeads(line, ends), class: "connector-arrows", fill: item.color }),
    );
    const labelEl = svgElement("g", { "data-id": item.id, class: "item connector" }, box);
    const nudges = !blocked && !containsBox(from, to) && !containsBox(to, from);
    return { el, labelEl, item, deps: [from, to], area, lane, base: points, points, nudges };
  }

  /**
   * Edge handles first so corners stay on top; edge handles are left out on sides too short on screen. With a
   * coarse primary pointer (a finger), each handle also gets a larger invisible hit area.
   */
  private resizeHandles(box: Placed, coarse: boolean): SVGElement[] {
    const size = HANDLE_SIZE / this.zoom;
    const touchSize = TOUCH_HANDLE_SIZE / this.zoom;
    const wide = box.w * this.zoom >= MIN_SIDE_FOR_EDGE_HANDLE;
    const tall = box.h * this.zoom >= MIN_SIDE_FOR_EDGE_HANDLE;
    const isCorner = (handle: ResizeHandle): boolean => handle.length === 2;
    const shown = (Object.keys(RESIZE_HANDLES) as ResizeHandle[])
      .filter((handle) => isCorner(handle) || ((handle === "n" || handle === "s") ? wide : tall))
      .sort((a, b) => Number(isCorner(a)) - Number(isCorner(b)));
    const position = (edge: "start" | "end" | undefined, start: number, length: number): number =>
      edge === "start" ? start : edge === "end" ? start + length : start + length / 2;
    const rect = (handle: ResizeHandle, side: number, className: string): SVGElement => {
      const edges = RESIZE_HANDLES[handle];
      return svgElement("rect", {
        x: position(edges.x, box.x, box.w) - side / 2,
        y: position(edges.y, box.y, box.h) - side / 2,
        width: side,
        height: side,
        class: className,
        "data-handle": handle,
        "data-cursor": resizeCursor(edges, box.angle),
        ...turnOf(box),
      });
    };
    const hits = coarse ? shown.map((handle) => rect(handle, touchSize, "handle handle-hit")) : [];
    return [...hits, ...shown.map((handle) => rect(handle, size, "handle"))];
  }

  /** The round handle that turns `item`, above its top side; while it is being turned with its angle and, when snapped, a guide. */
  private rotateHandle(item: BoxItem, turn: Overlay["turn"], coarse: boolean): SVGElement[] {
    const distance = (coarse ? TOUCH_ROTATE_HANDLE_DISTANCE : ROTATE_HANDLE_DISTANCE) / this.zoom;
    const x = item.x + item.w / 2;
    const y = item.y - distance;
    const circle = (diameter: number, className: string): SVGElement =>
      svgElement("circle", { cx: x, cy: y, r: diameter / 2 / this.zoom, class: className, "data-handle": "rotate", ...turnOf(item) });
    const parts: SVGElement[] = [svgElement("line", { x1: x, y1: y, x2: x, y2: item.y, class: "rotate-stem", ...turnOf(item) })];
    if (turn?.id === item.id) {
      if (turn.snapped) parts.push(svgElement("line", { x1: x, y1: y, x2: x, y2: item.y + item.h + distance, class: "guide", ...turnOf(item) }));
      const beyond = (coarse ? TOUCH_TURN_LABEL_DISTANCE : TURN_LABEL_DISTANCE) / this.zoom;
      const at = rotatePoint({ x, y: y - beyond }, center(item), item.angle ?? 0);
      const label = svgElement("text", { class: "turn-label", transform: `translate(${at.x} ${at.y}) scale(${1 / this.zoom})`, "dominant-baseline": "central" });
      label.textContent = `${Math.round(item.angle ?? 0)}°`;
      parts.push(label);
    }
    return [...parts, ...(coarse ? [circle(TOUCH_HANDLE_SIZE, "handle handle-hit")] : []), circle(HANDLE_SIZE, "handle")];
  }

  /** Outlines what made the only selected connector take its route, leaving out items this person does not get to see. */
  private renderShapers(items: Item[], selection: ReadonlySet<string>, concealed: ReadonlySet<string>): void {
    const node = selection.size === 1 ? this.nodes.get([...selection][0]) : undefined;
    const shapers =
      node?.item.kind === "connector"
        ? routeShapers(routeOf(node.item), node.deps[0], node.deps[1], items, node.lane, endsOf(node.item))
        : [];
    this.shaperLayer.replaceChildren(
      ...shapers
        .filter(({ id }) => !concealed.has(id))
        .map((item) => svgElement("rect", { ...rectOf(item), class: "route-shaper" })),
    );
  }

  private renderOverlay(items: Item[], selection: ReadonlySet<string>, overlay: Overlay, coarse: boolean): void {
    const children: SVGElement[] = [];
    const selected = items.filter((item) => selection.has(item.id));
    for (const item of selected) {
      if (isBoxItem(item)) {
        children.push(svgElement("rect", { ...rectOf(item), class: "selection-box" }));
        if (isLocked(item)) children.push(lockBadge(item, this.zoom));
        continue;
      }
      const node = this.nodes.get(item.id);
      const d = node?.el.querySelector(".connector-line")?.getAttribute("d");
      if (d) children.push(svgElement("path", { d, class: "selection-line" }));
    }
    for (const group of groupBounds(items, selection)) {
      const pad = GROUP_PADDING / this.zoom;
      children.push(
        svgElement("rect", { x: group.x - pad, y: group.y - pad, width: group.w + 2 * pad, height: group.h + 2 * pad, class: "group-box" }),
      );
    }
    const units = arrangeUnits(items, selection);
    const bounds = boundsOf(units);
    if (bounds && units.length > 1) {
      children.push(svgElement("rect", { x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h, class: "selection-bounds" }));
    }
    if (selection.size === 1 && units.length === 1 && canRotate(units[0])) children.push(...this.rotateHandle(units[0], overlay.turn, coarse));
    this.svg.classList.toggle("turning", overlay.turn !== undefined);
    if (bounds) children.push(...this.resizeHandles(units.length === 1 ? units[0] : bounds, coarse));
    if (overlay.highlight) children.push(svgElement("rect", { ...rectOf(overlay.highlight), class: "highlight-box" }));
    for (const guide of overlay.guides ?? []) {
      const [x1, y1, x2, y2] =
        guide.axis === "x" ? [guide.at, guide.from, guide.at, guide.to] : [guide.from, guide.at, guide.to, guide.at];
      children.push(svgElement("line", { x1, y1, x2, y2, class: "guide" }));
    }
    for (const spacing of overlay.spacings ?? []) children.push(spacingMarker(spacing, this.zoom));
    if (overlay.marquee) {
      const { x, y, w, h } = overlay.marquee;
      children.push(svgElement("rect", { x, y, width: w, height: h, class: "marquee" }));
    }
    if (overlay.draftBox) {
      const { kind, box } = overlay.draftBox;
      children.push(
        isShapeKind(kind)
          ? svgElement("path", { d: shapeGeometry(kind, box.w, box.h).path, transform: `translate(${box.x} ${box.y})`, class: "draft" })
          : svgElement("rect", { x: box.x, y: box.y, width: box.w, height: box.h, class: "draft" }),
      );
    }
    if (overlay.draftInk) {
      const { points, color, width } = overlay.draftInk;
      children.push(svgElement("path", { d: pathFromPoints(points), class: "ink-line", stroke: color, "stroke-width": width }));
    }
    if (overlay.draftConnector) {
      const { from, to } = overlay.draftConnector;
      const start = outlineToward(from, to);
      children.push(svgElement("path", { d: `M${start.x} ${start.y}L${to.x} ${to.y}`, class: "draft-line" }));
    }
    this.overlayLayer.replaceChildren(...children);
  }

  private renderCursors(peers: Peer[]): void {
    this.cursorLayer.replaceChildren(
      ...peers
        .filter((peer): peer is Peer & { cursor: Point } => peer.cursor !== undefined)
        .map((peer) => cursorMarker(peer, this.zoom)),
    );
  }
}

function cursorMarker(peer: Peer & { cursor: Point }, zoom: number): SVGGElement {
  const label = svgElement("text", { x: 18, y: 30, class: "cursor-name" });
  label.textContent = peer.name;
  return svgElement(
    "g",
    { transform: `translate(${peer.cursor.x} ${peer.cursor.y}) scale(${1 / zoom})` },
    svgElement("path", { d: CURSOR_PATH, fill: peer.color, class: "cursor-arrow" }),
    svgElement("rect", {
      x: 12,
      y: 16,
      width: peer.name.length * CURSOR_CHAR_WIDTH + 12,
      height: 20,
      rx: 4,
      fill: peer.color,
    }),
    label,
  );
}

const VOTE_RED = "#e53935";
const VOTE_FONT = "system-ui, -apple-system, sans-serif";

function voteText(text: string, x: number, y: number, size: number, fill: string): SVGTextElement {
  const el = svgElement("text", {
    x,
    y,
    "text-anchor": "middle",
    "dominant-baseline": "central",
    "font-family": VOTE_FONT,
    "font-size": size,
    "font-weight": 700,
    fill,
    "pointer-events": "none",
  });
  el.textContent = text;
  return el;
}

/** Badges keep their screen size, so the live view scales them by 1/zoom; exports use zoom 1 (board scale). */
export function badgeTransform(badge: VoteBadge, zoom: number): string {
  return `translate(${badge.x} ${badge.y}) scale(${1 / zoom})`;
}

function badgeMarker(badge: VoteBadge, zoom: number): SVGGElement {
  return svgElement(
    "g",
    { transform: badgeTransform(badge, zoom), class: "vote-badge", "data-vote-badge": badge.id },
    svgElement("circle", { r: 13, fill: VOTE_RED, stroke: "#ffffff", "stroke-width": 2 }),
    voteText(badge.text, 0, 0, 13, "#ffffff"),
  );
}

/** A total on the board, with its name and, for a finger, a larger area to press. */
function pressable(badge: SVGGElement, coarse: boolean): SVGGElement {
  const title = svgElement("title");
  title.textContent = t("Show the ranking");
  badge.prepend(title);
  if (coarse) badge.append(svgElement("circle", { r: 22, fill: "transparent" }));
  return badge;
}

const NO_VOTES_LEFT = "#757575";

/**
 * Controls below an item: add (+), and with votes of your own their count and remove (minus). Adding is dimmed without
 * votes left. For a finger (`coarse`) the buttons are larger and would cover neighboring items side by side, so an
 * item with votes shows only their count until it is the `open` one.
 */
function voteControl(item: BoxItem, own: number, canAdd: boolean, zoom: number, coarse: boolean, open: boolean): SVGGElement {
  const radius = coarse ? 22 : 13;
  const reach = coarse ? 46 : 30;
  const button = (cx: number, glyph: string, attrs: Attrs, enabled: boolean, quiet = false): SVGGElement =>
    svgElement(
      "g",
      { ...attrs, style: "cursor: pointer", opacity: enabled || coarse ? 1 : 0.4 },
      svgElement("circle", { cx, cy: 0, r: radius, fill: quiet ? "#ffffff" : enabled ? VOTE_RED : coarse ? NO_VOTES_LEFT : "#9e9e9e", stroke: "#ffffff", "stroke-width": 2 }),
      voteText(glyph, cx, 0, coarse ? 26 : 18, quiet ? VOTE_RED : "#ffffff"),
    );
  const count = voteText(String(own), 0, 0, coarse ? 18 : 14, "#212121");
  const add = (cx: number): SVGGElement => button(cx, "+", { class: "vote-add", "data-vote-add": item.id }, canAdd);
  const parts: SVGElement[] =
    own === 0 ? [add(0)]
    : coarse && !open ? [
        svgElement(
          "g",
          { class: "vote-own", "data-vote-open": item.id, style: "cursor: pointer" },
          svgElement("circle", { r: radius - 1.5, fill: "#ffffff", stroke: VOTE_RED, "stroke-width": 3 }),
          count,
        ),
      ]
    : [
        svgElement("rect", { x: -reach - radius - 3, y: -radius - 3, width: 2 * (reach + radius + 3), height: 2 * (radius + 3), rx: radius + 3, fill: "#ffffff", stroke: VOTE_RED, "stroke-width": 1.5 }),
        button(-reach, "\u2212", { class: "vote-remove", "data-vote-remove": item.id }, true, coarse),
        count,
        add(reach),
      ];
  const box = outerBox(item);
  return svgElement(
    "g",
    { transform: `translate(${box.x + box.w / 2} ${box.y + box.h}) scale(${1 / zoom}) translate(0 20)`, class: "vote-control", "data-vote-item": item.id },
    ...parts,
  );
}

const STEP_BUTTON_HEIGHT = 32;
const TOUCH_STEP_BUTTON_HEIGHT = 44;
const STEP_BUTTON_CHAR_WIDTH = 7.2;
const STEP_BUTTON_PADDING = 12;
/** Screen px left free between the button and the frame below it, where the title line is lower than the button. */
const STEP_BUTTON_LIFT = 2;

/** The width of the button with `label`, estimated from its length. */
const stepButtonWidth = (label: string): number => Math.ceil(label.length * STEP_BUTTON_CHAR_WIDTH) + 2 * STEP_BUTTON_PADDING;

/** The button at the right end of a frame's title line, at the same size on the screen at every zoom; without a `width` it is as wide as high. */
function stepButton(frame: FrameItem, text: string, width: number | undefined, zoom: number, coarse: boolean): SVGGElement {
  const h = coarse ? TOUCH_STEP_BUTTON_HEIGHT : STEP_BUTTON_HEIGHT;
  const w = width ?? h;
  const middle = -Math.max((FRAME_TITLE_HEIGHT / 2) * zoom, h / 2 + STEP_BUTTON_LIFT);
  const hint = t("Copy stickies to next step");
  const title = svgElement("title");
  title.textContent = hint;
  const label = svgElement("text", { x: -w / 2, y: middle, "text-anchor": "middle", "dominant-baseline": "central" });
  label.textContent = text;
  return svgElement(
    "g",
    { transform: `translate(${frame.x + frame.w} ${frame.y}) scale(${1 / zoom})`, class: "step-button", role: "button", "aria-label": hint, "data-step-button": frame.id },
    title,
    svgElement("rect", { x: -w, y: middle - h / 2, width: w, height: h, rx: 8 }),
    label,
  );
}

function lockBadge(item: Placed, zoom: number): SVGGElement {
  const box = outerBox(item);
  const size = LOCK_BADGE_SIZE;
  return svgElement(
    "g",
    { transform: `translate(${box.x + box.w} ${box.y}) scale(${1 / zoom}) translate(${-size - 4} 4)`, class: "lock-badge" },
    svgElement("rect", { width: size, height: size, rx: 4 }),
    svgElement("path", { d: LOCK_PATH }),
  );
}

function spacingMarker(spacing: Spacing, zoom: number): SVGGElement {
  const tick = SPACING_TICK / zoom;
  const along = (position: number, offset: number): Point =>
    spacing.axis === "x" ? { x: position, y: spacing.at + offset } : { x: spacing.at + offset, y: position };
  const line = (a: Point, b: Point): SVGLineElement =>
    svgElement("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "spacing" });
  const middle = along((spacing.from + spacing.to) / 2, 0);
  const label = svgElement("text", { class: "spacing-label", y: -6 });
  label.textContent = String(Math.round(spacing.to - spacing.from));
  return svgElement(
    "g",
    {},
    line(along(spacing.from, 0), along(spacing.to, 0)),
    line(along(spacing.from, -tick), along(spacing.from, tick)),
    line(along(spacing.to, -tick), along(spacing.to, tick)),
    svgElement("g", { transform: `translate(${middle.x} ${middle.y}) scale(${1 / zoom})` }, label),
  );
}

/** Puts the text of `item` into its label; a frame's title has one line and no formats. */
function fillLabel(label: HTMLElement, item: Item): void {
  if (item.kind === "frame") label.textContent = item.text;
  else drawLabel(label, runsOf(item));
}

function copyAttributes(target: Element, source: Element): void {
  for (const { name, value } of [...source.attributes]) target.setAttribute(name, value);
}

/** Redraws `target`, a box item being edited, as `source`, keeping `target`'s label element (and its focus and text). */
function patchBoxItem(target: SVGGElement, source: SVGGElement): void {
  const [to, from] = [target, source].map((el) => {
    const cell = el.querySelector<HTMLElement>(".cell")!;
    return { cell, box: cell.parentElement!, label: cell.querySelector<HTMLElement>(".label")! };
  });
  copyAttributes(target, source);
  for (const child of [...target.children]) if (child !== to.box) child.remove();
  to.box.before(...[...source.children].filter((child) => child !== from.box));
  copyAttributes(to.box, from.box);
  to.cell.style.cssText = from.cell.style.cssText;
  to.label.className = from.label.className;
  to.label.style.cssText = from.label.style.cssText;
}

/** Puts sibling elements in this order without moving the one at index `fixed`: moving an element takes its focus. */
function orderAround(elements: Element[], fixed: number): void {
  const anchor = elements[fixed];
  for (let i = fixed - 1, next = anchor; i >= 0; next = elements[i--]) {
    if (elements[i].nextElementSibling !== next) next.before(elements[i]);
  }
  for (let i = fixed + 1, previous = anchor; i < elements.length; previous = elements[i++]) {
    if (previous.nextElementSibling !== elements[i]) previous.after(elements[i]);
  }
}

const samePoints = (a: Point[], b: Point[]): boolean =>
  a === b || (a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y));

const sameLane = (a: Lane, b: Lane): boolean =>
  a.offset === b.offset && a.at === b.at && a.loop === b.loop && a.spread === b.spread;


const SHAPE_LINE_COLOR = "rgba(0, 0, 0, 0.35)";
const FRAME_LINE_COLOR = "#b0bec5";

/** The line around a shape or frame. Dashes grow with a thick line, so that gaps stay visible. */
function lineAttrs(item: ShapeItem | FrameItem): Attrs {
  const width = lineWidthOf(item);
  if (width === 0) return { stroke: "none" };
  const dash = Math.max(6, width * 3);
  return {
    stroke: item.lineColor ?? (item.kind === "frame" ? FRAME_LINE_COLOR : SHAPE_LINE_COLOR),
    "stroke-width": width,
    ...(item.lineStyle === "dashed" ? { "stroke-dasharray": `${dash} ${(dash * 2) / 3}` } : {}),
  };
}

/** The body of a shape (see `shapeGeometry`), with its fill made see-through by `fillOpacity`, plus any detail stroke. */
function shapeBody(item: ShapeItem): SVGElement[] {
  const { path, detail } = shapeGeometry(item.shape, item.w, item.h);
  const attrs: Attrs = { class: "shape-body", fill: item.color, ...(item.fillOpacity === undefined ? {} : { "fill-opacity": item.fillOpacity }), ...lineAttrs(item) };
  return [svgElement("path", { d: path, ...attrs }), ...(detail ? [svgElement("path", { d: detail, class: "shape-detail", ...lineAttrs(item) })] : [])];
}

/** An icon's paths, built one by one from its checked fields and clipped to the area it shows. */
function iconDrawing(item: IconItem): SVGElement {
  const paths = (data: string, rule: string): SVGElement[] =>
    iconPaths(data).map((d) => svgElement("path", { d, fill: item.color, "fill-rule": rule }));
  return svgElement(
    "svg",
    { width: item.w, height: item.h, viewBox: `${item.vx} ${item.vy} ${item.vw} ${item.vh}`, preserveAspectRatio: "none" },
    ...paths(item.path, "nonzero"),
    ...paths(item.evenOddPath, "evenodd"),
  );
}

/**
 * The nested svg of an ink item. An axis with no extent (size or view size 0, e.g. a perfectly straight stroke from
 * an import) would disable rendering, so it is drawn 1:1 in a 1 px band around its middle instead.
 */
export function inkViewport(item: Pick<InkItem, "w" | "h" | "vw" | "vh">): Attrs {
  const axis = (size: number, view: number): [number, number, number, number] =>
    size > 0 && view > 0 ? [0, size, 0, view] : [size / 2 - 0.5, 1, view / 2 - 0.5, 1];
  const [x, width, vx, vw] = axis(item.w, item.vw);
  const [y, height, vy, vh] = axis(item.h, item.vh);
  return { x, y, width, height, viewBox: `${vx} ${vy} ${vw} ${vh}` };
}
