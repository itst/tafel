import { HANDWRITING } from "../shared/protocol";
import { t } from "./i18n";
import { outerBox } from "./rotation";
export type Point = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };
/**
 * A box and the degrees it is turned clockwise around its middle; absent means straight. `x`, `y`, `w` and `h` are
 * those before turning: what an item covers on the board is its `outerBox` (`rotation.ts`).
 */
export type Placed = Box & { angle?: number };
export type View = { x: number; y: number; zoom: number };

type Boxed = Placed & { id: string; locked?: true; group?: string };

const BUILT_IN = ["standard", "serif", "hand", "mono"] as const;
const NAMED = "name:";
/**
 * The fonts an item's text can have. The first four come from the device (`itemStyles.ts`); `mono` is fixed-width, for
 * ASCII art and code. One with a name is a font of the relay (`relayFonts.ts`), or else one installed on the device.
 */
export type Font = (typeof BUILT_IN)[number] | `${typeof NAMED}${string}`;
const isNamed = (font: string): font is `${typeof NAMED}${string}` => font.startsWith(NAMED);
export const namedFont = (name: string): Font => `${NAMED}${name}`;
/** How a part of a label's text can be formatted. */
export type Format = "bold" | "italic" | "strike";
export type Formats = { [K in Format]?: true };
/**
 * A piece of a label's text and its formats, as in the Delta format of Yjs and Quill. An item has `runs` only if some
 * of its text is formatted, and they count only while together they hold exactly that text (`runsOf` in `runs.ts`).
 */
export type Run = { insert: string; attributes?: Formats };
/**
 * `font` is only ever "mono", and every other font but the standard one is in `typeface`: pages from before there were
 * others hide items with a `font` they do not know. Read both with `fontOf`.
 */
type Labelled = { text: string; color: string; fontSize: number; font?: "mono"; typeface?: string; runs?: Run[] };
export type StickyItem = Boxed & Labelled & { kind: "sticky" };
export type TextItem = Boxed & Labelled & { kind: "text" };
export type ShapeKind = "rect" | "ellipse" | "triangle" | "diamond" | "cylinder" | "chevron" | "speech" | "cloud" | "star";
/** Every shape, in the order the shape picker shows them: basic, diagram and workshop shapes, three of each. */
export const SHAPE_KINDS: readonly ShapeKind[] = ["rect", "ellipse", "triangle", "diamond", "cylinder", "chevron", "speech", "cloud", "star"];
export const isShapeKind = (value: unknown): value is ShapeKind => SHAPE_KINDS.some((shape) => shape === value);
/**
 * The line around a shape or frame; what is absent has the default look. `lineWidth` 0 means no line. `lineStyle` is a
 * string, so that a page shows an item with a style only later versions know, with a solid line.
 */
export type Outlined = { lineColor?: string; lineWidth?: number; lineStyle?: "dashed" | (string & {}) };
export const DEFAULT_LINE_WIDTH = 1.5;
export const MAX_LINE_WIDTH = 40;
export const isOutlined = (item: Item): item is ShapeItem | FrameItem => item.kind === "shape" || item.kind === "frame";
export const lineWidthOf = (item: Outlined): number => item.lineWidth ?? DEFAULT_LINE_WIDTH;
/** `fillOpacity` (0.1–1) makes the fill see-through, the outline and label stay opaque; absent means opaque. */
export type ShapeItem = Boxed & Labelled & Outlined & { kind: "shape"; shape: ShapeKind; fillOpacity?: number };
export const MIN_FILL_OPACITY = 0.1;
export const SEE_THROUGH_OPACITY = 0.5;
/**
 * `fillOpacity` (0.1–1) as for shapes, but absent means `LEGACY_FRAME_OPACITY`, the fixed see-through fill frames
 * had before they could be opaque, so frames saved back then keep their look; new frames store 1.
 */
export type FrameItem = Boxed & Outlined & { kind: "frame"; text: string; color: string; fillOpacity?: number };
export const LEGACY_FRAME_OPACITY = 0.6;
/** The fill opacity a shape or frame is drawn with; see `ShapeItem` and `FrameItem` for what absent means. */
export const fillOpacityOf = (item: ShapeItem | FrameItem): number =>
  item.fillOpacity ?? (item.kind === "frame" ? LEGACY_FRAME_OPACITY : 1);
export type InkItem = Boxed & {
  kind: "ink";
  path: string;
  vw: number;
  vh: number;
  color: string;
  width: number;
};
export type ImageItem = Boxed & { kind: "image"; src: string };
/**
 * A drawing in one color, read from an SVG (`readIcon`). `path` and `evenOddPath` hold its path data by fill rule,
 * one path per line (`hasIconPaths`), at least one of them not empty; `vx`, `vy`, `vw`, `vh` is the area of it shown.
 */
export type IconItem = Boxed & {
  kind: "icon";
  path: string;
  evenOddPath: string;
  vx: number;
  vy: number;
  vw: number;
  vh: number;
  color: string;
};
export type ConnectorRoute = "straight" | "angled" | "rounded";
export const CONNECTOR_ROUTES: readonly ConnectorRoute[] = ["straight", "angled", "rounded"];
/** Where a connector has arrowheads: at `to` (the default, not stored), at both ends, or none (an undirected line). */
export type ConnectorEnds = "end" | "both" | "none";
export type ConnectorItem = {
  id: string;
  kind: "connector";
  from: string;
  to: string;
  color: string;
  locked?: true;
  route?: ConnectorRoute;
  ends?: Exclude<ConnectorEnds, "end">;
  label?: string;
  /** The formats in `label`; see `Run`. */
  runs?: Run[];
  /** Where someone put the label, as a fraction of the connector's length from `from`; absent means placed automatically. */
  labelAt?: number;
};

export const routeOf = (connector: ConnectorItem): ConnectorRoute => connector.route ?? "straight";
export const endsOf = (connector: ConnectorItem): ConnectorEnds => connector.ends ?? "end";

export type BoxItem = StickyItem | TextItem | ShapeItem | FrameItem | InkItem | ImageItem | IconItem;
export type TextBearingItem = StickyItem | TextItem | ShapeItem | FrameItem;
export type Item = BoxItem | ConnectorItem;

export type CreatableKind = "sticky" | "text" | "frame" | ShapeKind;
export type Tool = "select" | CreatableKind | "pen" | "connector";

const CREATABLE_KINDS: ReadonlySet<Tool> = new Set<CreatableKind>(["sticky", "text", "frame", ...SHAPE_KINDS]);

/** Whether `tool` draws a new box item of its own kind. */
export const isCreatableKind = (tool: Tool): tool is CreatableKind => CREATABLE_KINDS.has(tool);

export const STICKY_COLORS = ["#fff176", "#ffcc80", "#f48fb1", "#ce93d8", "#90caf9", "#80deea", "#a5d6a7", "#ffffff"];
/** Fills shown after a long hover over the fill swatches; all light enough for the dark label text. */
export const MORE_FILL_COLORS = [
  "#fff9c4",
  "#ffe0b2",
  "#ffccbc",
  "#f8bbd0",
  "#e1bee7",
  "#d1c4e9",
  "#c5cae9",
  "#bbdefb",
  "#b2ebf2",
  "#b2dfdb",
  "#c8e6c9",
  "#dcedc8",
  "#f0f4c3",
  "#d7ccc8",
  "#f5f5f5",
  "#e0e0e0",
  "#ffd54f",
  "#ffb74d",
  "#ff8a65",
  "#f06292",
  "#ba68c8",
  "#9575cd",
  "#7986cb",
  "#64b5f6",
  "#4dd0e1",
  "#4db6ac",
  "#81c784",
  "#aed581",
  "#dce775",
  "#a1887f",
  "#bdbdbd",
  "#90a4ae",
];
/** Ink, text and connector colors shown after a long hover over the stroke swatches. */
export const MORE_INK_COLORS = [
  "#b71c1c",
  "#c2185b",
  "#7b1fa2",
  "#512da8",
  "#303f9f",
  "#1565c0",
  "#0277bd",
  "#00838f",
  "#00695c",
  "#2e7d32",
  "#558b2f",
  "#f9a825",
  "#ef6c00",
  "#d84315",
  "#5d4037",
  "#455a64",
  "#ff5252",
  "#ff4081",
  "#e040fb",
  "#7c4dff",
  "#536dfe",
  "#448aff",
  "#40c4ff",
  "#00bcd4",
  "#1de9b6",
  "#00c853",
  "#76ff03",
  "#c6ff00",
  "#ffd600",
  "#ffab00",
  "#ff6d00",
  "#bdbdbd",
];
export const INK_COLORS = ["#212121", "#e53935", "#fb8c00", "#43a047", "#1e88e5", "#8e24aa", "#757575", "#ffffff"];
/** New connectors' color: a soft blue grey (one of `MORE_FILL_COLORS`), so arrows stay behind the notes they join. */
export const CONNECTOR_COLOR = "#90a4ae";

export const DEFAULT_SIZES: Record<CreatableKind, { w: number; h: number }> = {
  sticky: { w: 160, h: 160 },
  text: { w: 240, h: 40 },
  rect: { w: 180, h: 110 },
  ellipse: { w: 180, h: 110 },
  triangle: { w: 160, h: 140 },
  diamond: { w: 180, h: 120 },
  cylinder: { w: 140, h: 160 },
  chevron: { w: 200, h: 100 },
  speech: { w: 200, h: 140 },
  cloud: { w: 220, h: 140 },
  star: { w: 170, h: 160 },
  frame: { w: 560, h: 380 },
};

export const MIN_SIZE = 20;
export const FONT_SIZES = [10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80, 96, 128, 160, 200];
export const FRAME_TITLE_HEIGHT = 48;

/** Random UUID v4; unlike `crypto.randomUUID` this also works on plain-HTTP pages. */
export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const isLocked = (item: Item): boolean => item.locked === true;

/** Whether `item` keeps its proportions when resized: a stretched picture looks wrong. */
export const keepsAspect = (item: Item): boolean => item.kind === "image" || item.kind === "icon";

export const isBoxItem = (item: Item): item is BoxItem => item.kind !== "connector";

export const hasText = (item: Item): item is TextBearingItem =>
  item.kind === "sticky" || item.kind === "text" || item.kind === "shape" || item.kind === "frame";

/** The text or label of `item`, empty when it has none. */
export const textOf = (item: Item): string => (item.kind === "connector" ? (item.label ?? "") : hasText(item) ? item.text : "");

export type FontSizedItem = StickyItem | TextItem | ShapeItem;

export const hasFontSize = (item: Item): item is FontSizedItem =>
  item.kind === "sticky" || item.kind === "text" || item.kind === "shape";

/** The font of `item`, or undefined for one that only a later version knows; it is shown in the standard font. */
export function fontOf(item: FontSizedItem): Font | undefined {
  if (item.font === "mono") return "mono";
  const { typeface = "standard" } = item;
  return isNamed(typeface) ? typeface : BUILT_IN.find((font) => font === typeface);
}

/** The name of the font that `item` uses and a relay may have: one named in the menu, or the one for Handwriting. */
export function servedFontOf(item: Item): string | undefined {
  const font = hasFontSize(item) ? fontOf(item) : undefined;
  if (font === "hand") return HANDWRITING;
  return font && isNamed(font) ? font.slice(NAMED.length) : undefined;
}

/** The next size in `FONT_SIZES` above (`step` 1) or below (`step` -1) `size`; stays put at either end. */
export function stepFontSize(size: number, step: 1 | -1): number {
  const next = step > 0 ? FONT_SIZES.find((s) => s > size) : [...FONT_SIZES].reverse().find((s) => s < size);
  return next ?? size;
}

export function createBoxItem(kind: CreatableKind, box: Box, text = ""): BoxItem {
  const base = { id: newId(), ...box };
  switch (kind) {
    case "sticky":
      return { ...base, kind, text, color: STICKY_COLORS[0], fontSize: 18 };
    case "text":
      return { ...base, kind, text, color: INK_COLORS[0], fontSize: 24 };
    case "frame":
      return { ...base, kind, text: text || t("Frame"), color: "#eceff1", fillOpacity: 1 };
    default:
      return {
        ...base,
        kind: "shape",
        shape: kind,
        text,
        color: STICKY_COLORS[4],
        fontSize: 18,
      };
  }
}

/** A new connector from `from` to `to`; the default straight route and arrow at the end are left out, as stored connectors do. */
export function createConnector(from: string, to: string, route: ConnectorRoute = "straight", ends: ConnectorEnds = "end"): ConnectorItem {
  const connector: ConnectorItem = { id: newId(), kind: "connector", from, to, color: CONNECTOR_COLOR };
  return { ...connector, ...(route === "straight" ? {} : { route }), ...(ends === "end" ? {} : { ends }) };
}

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

export const center = (b: Box): Point => ({
  x: b.x + b.w / 2,
  y: b.y + b.h / 2,
});

/** The frame's box including its title band above it. */
export const frameBox = (frame: FrameItem): Box => ({
  x: frame.x,
  y: frame.y - FRAME_TITLE_HEIGHT,
  w: frame.w,
  h: frame.h + FRAME_TITLE_HEIGHT,
});

export function boxFromPoints(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

/** Whether `inner` lies fully inside `outer`, each measured by the box around it. */
export function containsBox(outer: Placed, inner: Placed): boolean {
  const [a, b] = [outerBox(outer), outerBox(inner)];
  return b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
}

/** Whether the boxes around `first` and `second` overlap. */
export function intersects(first: Placed, second: Placed): boolean {
  const [a, b] = [outerBox(first), outerBox(second)];
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function boundsOf(placed: Placed[]): Box | undefined {
  if (placed.length === 0) return undefined;
  const boxes = placed.map(outerBox);
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: right - x, h: bottom - y };
}

/** The box around `placed`, grown by `p` on every side. */
export function padded(placed: Placed, p: number): Box {
  const box = outerBox(placed);
  return { x: box.x - p, y: box.y - p, w: box.w + 2 * p, h: box.h + 2 * p };
}

/** Point where the ray from the box center toward `target` leaves the box. */
export function edgePoint(box: Box, target: Point): Point {
  const c = center(box);
  const dx = target.x - c.x;
  const dy = target.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const scale = Math.min(
    dx === 0 ? Infinity : box.w / 2 / Math.abs(dx),
    dy === 0 ? Infinity : box.h / 2 / Math.abs(dy),
  );
  return { x: c.x + dx * scale, y: c.y + dy * scale };
}

export function connectorEndpoints(from: Box, to: Box): [Point, Point] {
  return [edgePoint(from, center(to)), edgePoint(to, center(from))];
}
