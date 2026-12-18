/**
 * What a board is made of, and which items are valid: for the page (`src/`) and the relay (`server/`). Erasable
 * TypeScript without DOM or Node APIs, like `protocol.ts`.
 */

import { MAX_BOARD_BYTES, MAX_BOARD_ITEMS } from "./protocol.ts";

export type Point = { x: number; y: number };
export type Box = { x: number; y: number; w: number; h: number };
/**
 * A box and the degrees it is turned clockwise around its middle; absent means straight. `x`, `y`, `w` and `h` are
 * those before turning: what an item covers on the board is its `outerBox`.
 */
export type Placed = Box & { angle?: number };

type Boxed = Placed & { id: string; locked?: true; group?: string };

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

/**
 * The line around a shape or frame; what is absent has the default look. `lineWidth` 0 means no line. `lineStyle` is a
 * string, so that a page shows an item with a style only later versions know, with a solid line.
 */
export type Outlined = { lineColor?: string; lineWidth?: number; lineStyle?: "dashed" | (string & {}) };

export const MAX_LINE_WIDTH = 40;

/** `fillOpacity` (0.1–1) makes the fill see-through, the outline and label stay opaque; absent means opaque. */
export type ShapeItem = Boxed & Labelled & Outlined & { kind: "shape"; shape: ShapeKind; fillOpacity?: number };
export const MIN_FILL_OPACITY = 0.1;

/**
 * `fillOpacity` (0.1–1) as for shapes, but absent means `LEGACY_FRAME_OPACITY`, the fixed see-through fill frames
 * had before they could be opaque, so frames saved back then keep their look; new frames store 1.
 * `order` is the place among the frames listed beside it, counted from 0; absent means by position.
 */
export type FrameItem = Boxed & Outlined & { kind: "frame"; text: string; color: string; fillOpacity?: number; order?: number };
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

export type BoxItem = StickyItem | TextItem | ShapeItem | FrameItem | InkItem | ImageItem | IconItem;
export type TextBearingItem = StickyItem | TextItem | ShapeItem | FrameItem;
export type Item = BoxItem | ConnectorItem;

export const isBoxItem = (item: Item): item is BoxItem => item.kind !== "connector";

export const hasText = (item: Item): item is TextBearingItem =>
  item.kind === "sticky" || item.kind === "text" || item.kind === "shape" || item.kind === "frame";

/** Every format text can have, in the order their tags are nested, outermost first. */
export const FORMATS: readonly Format[] = ["bold", "italic", "strike"];

/** The items whose text can be formatted: all with text but frames, whose titles appear as plain text in lists. */
export type FormattableItem = StickyItem | TextItem | ShapeItem | ConnectorItem;
export const isFormattable = (item: Item): item is FormattableItem => item.kind === "connector" || (hasText(item) && item.kind !== "frame");

/** `degrees` as an angle from 0 up to, but not including, 360. */
export const normalizedAngle = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** The cosine and sine of `degrees`, exact for multiples of 90, so that those turns leave no rounding errors. */
function direction(degrees: number): [cos: number, sin: number] {
  switch (normalizedAngle(degrees)) {
    case 0:
      return [1, 0];
    case 90:
      return [0, 1];
    case 180:
      return [-1, 0];
    case 270:
      return [0, -1];
  }
  const radians = (degrees * Math.PI) / 180;
  return [Math.cos(radians), Math.sin(radians)];
}

/** `p` turned clockwise around `around`. */
export function rotatePoint(p: Point, around: Point, degrees: number): Point {
  const [cos, sin] = direction(degrees);
  const [dx, dy] = [p.x - around.x, p.y - around.y];
  return { x: around.x + dx * cos - dy * sin, y: around.y + dx * sin + dy * cos };
}

/** The upright box around `placed` as it is shown, turned by its angle; `placed` itself when it is straight. */
export function outerBox(placed: Placed): Box {
  if (!placed.angle) return placed;
  const [cos, sin] = direction(placed.angle).map(Math.abs);
  const w = placed.w * cos + placed.h * sin;
  const h = placed.w * sin + placed.h * cos;
  return { x: placed.x + (placed.w - w) / 2, y: placed.y + (placed.h - h) / 2, w, h };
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

export const MAX_ICON_PATH = 200_000;
export const MAX_ICON_PATHS = 500;

const ICON_PATHS = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE.,+\- ]*(?:\n[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE.,+\- ]*)*$/;

/** Path data in the form icons store it: lines of plain path commands and numbers, each starting with a move. Empty is valid. */
const isIconPath = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_ICON_PATH && (value === "" || ICON_PATHS.test(value));

/** The single paths in an icon's path data. */
export const iconPaths = (data: string): string[] => (data === "" ? [] : data.split("\n"));

/** How many paths an icon draws, under both fill rules. */
export const iconPathCount = (icon: Pick<IconItem, "path" | "evenOddPath">): number =>
  iconPaths(icon.path).length + iconPaths(icon.evenOddPath).length;

/** Whether both fields hold checked path data, together of at least one and at most `MAX_ICON_PATHS` paths. */
export function hasIconPaths(icon: { path?: unknown; evenOddPath?: unknown }): boolean {
  const { path, evenOddPath } = icon;
  if (!isIconPath(path) || !isIconPath(evenOddPath)) return false;
  const count = iconPathCount({ path, evenOddPath });
  return count > 0 && count <= MAX_ICON_PATHS;
}

const MAX_ID = 64;
const MAX_TEXT = 20_000;
const MAX_NAME = 200;
export const MAX_COORDINATE = 10_000_000;
const MAX_EXTENT = 1_000_000;
const MAX_ORDER = 1e9;
const MAX_PATH = 2_000_000;
const COLOR = /^#[0-9a-f]{6}$/i;
const INK_PATH = /^[MQLl0-9.\-e ]*$/;
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_DATA_URL = "data:image/jpeg;base64,".length + Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const ITEM_OVERHEAD_BYTES = 256;
const RUN_OVERHEAD_BYTES = 32;
const MAX_LINE_STYLE = 32;
/** Room for the longest folder name, which is what a relay calls its fonts by. */
const MAX_TYPEFACE = 300;
const MAX_FORMATS = 8;
const MAX_FORMAT_NAME = 32;
const MAX_FORMAT_VALUE = 64;
const IMAGE_DATA_URL = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]*={0,2})$/;
const SIGNATURE_CHARS = 16;
const SIGNATURES: Record<string, { start: number[]; end: number[] }> = {
  png: { start: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], end: [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82] },
  jpeg: { start: [0xff, 0xd8, 0xff], end: [0xff, 0xd9] },
};

const validated = new WeakSet<object>();

export const isNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
/** A plain object (`{}` literal or JSON), so no prototype can smuggle in inherited fields. */
export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
const isText = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
/** The font of an item with text; see `Labelled`. Any short `typeface` is let through, as a later version may add some. */
const hasValidFont = ({ font, typeface }: Record<string, unknown>): boolean =>
  (font === undefined || font === "mono") && (typeface === undefined || (isText(typeface, MAX_TYPEFACE) && typeface !== ""));
/** Formats this release knows; others, which a later one may add, are let through so that the item stays visible. */
const KNOWN_FORMATS: ReadonlySet<string> = new Set(FORMATS);
const isFormatValue = (value: unknown): boolean =>
  typeof value === "boolean" || isNumber(value, -Number.MAX_VALUE, Number.MAX_VALUE) || isText(value, MAX_FORMAT_VALUE);
function areFormats(value: unknown): boolean {
  if (value === undefined) return true;
  if (!isPlainObject(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length <= MAX_FORMATS &&
    entries.every(([name, set]) => (KNOWN_FORMATS.has(name) ? set === true : name.length <= MAX_FORMAT_NAME && isFormatValue(set)))
  );
}
/** Runs of text (see `Run`). Whether they match the item's text does not matter here: if not, they are ignored. */
function areRuns(value: unknown): boolean {
  if (value === undefined) return true;
  if (!Array.isArray(value)) return false;
  let length = 0;
  return value.every((run: unknown) => {
    if (!isPlainObject(run) || !isText(run.insert, MAX_TEXT) || run.insert === "" || !areFormats(run.attributes)) return false;
    length += run.insert.length;
    return length <= MAX_TEXT && Object.keys(run).every((key) => key === "insert" || key === "attributes");
  });
}
/** An item id: a non-empty string of at most `MAX_ID` characters. */
export const isItemId = (value: unknown): value is string => isText(value, MAX_ID) && value.length > 0;
export const isColor = (value: unknown): value is string => typeof value === "string" && COLOR.test(value);
/** The outline of a shape or frame. Any short style is let through; see `Outlined`. */
const isOutlined = (item: Record<string, unknown>): boolean =>
  (item.lineColor === undefined || isColor(item.lineColor)) &&
  (item.lineWidth === undefined || isNumber(item.lineWidth, 0, MAX_LINE_WIDTH)) &&
  (item.lineStyle === undefined || isText(item.lineStyle, MAX_LINE_STYLE));

const bytesOf = (base64: string): number[] => Array.from(atob(base64), (char) => char.charCodeAt(0));
const startsWith = (bytes: number[], prefix: number[]): boolean => prefix.every((byte, index) => bytes[index] === byte);
const endsWith = (bytes: number[], suffix: number[]): boolean =>
  suffix.every((byte, index) => bytes[bytes.length - suffix.length + index] === byte);

/**
 * True for a PNG or JPEG data URL of at most 4 MB whose bytes start and end like the declared format.
 * Only the first and last few bytes are decoded, so no image decoder ever sees rejected data.
 */
export function isImageDataUrl(value: unknown): value is string {
  if (typeof value !== "string" || value.length > MAX_IMAGE_DATA_URL) return false;
  const match = IMAGE_DATA_URL.exec(value);
  if (!match || match[2].length < SIGNATURE_CHARS * 2) return false;
  const signature = SIGNATURES[match[1]];
  const data = match[2];
  return (
    startsWith(bytesOf(data.slice(0, SIGNATURE_CHARS)), signature.start) &&
    endsWith(bytesOf(data.slice(-SIGNATURE_CHARS)), signature.end)
  );
}

/** Whether `item` has a position and size within the limits; other fields are not looked at. */
export function hasValidBox(item: Record<string, unknown>): boolean {
  return (
    isNumber(item.x, -MAX_COORDINATE, MAX_COORDINATE) &&
    isNumber(item.y, -MAX_COORDINATE, MAX_COORDINATE) &&
    isNumber(item.w, 0, MAX_EXTENT) &&
    isNumber(item.h, 0, MAX_EXTENT)
  );
}

function check(item: Record<string, unknown>): boolean {
  if (!isItemId(item.id) || (item.locked !== undefined && item.locked !== true)) return false;
  if (item.kind === "connector") {
    return (
      isText(item.from, MAX_ID) &&
      isText(item.to, MAX_ID) &&
      isColor(item.color) &&
      item.group === undefined &&
      item.angle === undefined &&
      (item.route === undefined || CONNECTOR_ROUTES.some((route) => route === item.route)) &&
      (item.ends === undefined || item.ends === "both" || item.ends === "none") &&
      (item.label === undefined || isText(item.label, MAX_TEXT)) &&
      areRuns(item.runs) &&
      (item.labelAt === undefined || isNumber(item.labelAt, 0, 1))
    );
  }
  if (!hasValidBox(item) || (item.group !== undefined && !isText(item.group, MAX_ID))) return false;
  if (item.angle !== undefined && (item.kind === "frame" || !isNumber(item.angle, 0, 360))) return false;
  switch (item.kind) {
    case "sticky":
    case "text":
      return isText(item.text, MAX_TEXT) && isColor(item.color) && isNumber(item.fontSize, 4, 400) && hasValidFont(item) && areRuns(item.runs);
    case "shape":
      return (
        SHAPE_KINDS.some((shape) => shape === item.shape) &&
        isText(item.text, MAX_TEXT) &&
        isColor(item.color) &&
        isNumber(item.fontSize, 4, 400) &&
        hasValidFont(item) &&
        areRuns(item.runs) &&
        (item.fillOpacity === undefined || isNumber(item.fillOpacity, MIN_FILL_OPACITY, 1)) &&
        isOutlined(item)
      );
    case "frame":
      return (
        isText(item.text, MAX_TEXT) &&
        isColor(item.color) &&
        (item.fillOpacity === undefined || isNumber(item.fillOpacity, MIN_FILL_OPACITY, 1)) &&
        (item.order === undefined || isNumber(item.order, 0, MAX_ORDER)) &&
        isOutlined(item)
      );
    case "ink":
      return (
        isText(item.path, MAX_PATH) &&
        INK_PATH.test(item.path) &&
        isNumber(item.vw, 0, MAX_EXTENT) &&
        isNumber(item.vh, 0, MAX_EXTENT) &&
        isColor(item.color) &&
        isNumber(item.width, 0.1, 100)
      );
    case "image":
      return isImageDataUrl(item.src);
    case "icon":
      return (
        hasIconPaths(item) &&
        isNumber(item.vx, -MAX_COORDINATE, MAX_COORDINATE) &&
        isNumber(item.vy, -MAX_COORDINATE, MAX_COORDINATE) &&
        isNumber(item.vw, Number.MIN_VALUE, MAX_EXTENT) &&
        isNumber(item.vh, Number.MIN_VALUE, MAX_EXTENT) &&
        isColor(item.color)
      );
    default:
      return false;
  }
}

/** True if `value` is a well-formed item, as required for anything from peers, imports or the clipboard. Results are cached per object, so unchanged items are checked once. */
export function isValidItem(value: unknown): value is Item {
  if (typeof value !== "object" || value === null) return false;
  if (validated.has(value)) return true;
  if (!isPlainObject(value)) return false;
  const valid = check(value);
  if (valid) validated.add(value);
  return valid;
}

/** Approximate stored size of a run; the formats this release knows are part of `RUN_OVERHEAD_BYTES`. */
function runSize({ insert, attributes = {} }: Run): number {
  const later = Object.entries(attributes).filter(([name]) => !KNOWN_FORMATS.has(name));
  return later.reduce((sum, [name, value]) => sum + name.length + String(value).length, insert.length + RUN_OVERHEAD_BYTES);
}

const laterFieldSizes = new WeakMap<Item, number>();

/**
 * Approximate stored size of the fields this version does not know: a later one's, which are kept, or anything a
 * modified client wrote. Counted so a board cannot be filled past its limit with them. Remembered per item.
 */
function laterFieldsSize(item: Item): number {
  const known = laterFieldSizes.get(item);
  if (known !== undefined) return known;
  const fields: Record<string, true> = ITEM_FIELDS[item.kind];
  let size = 0;
  for (const [name, value] of Object.entries(item)) {
    if (!Object.hasOwn(fields, name)) size += name.length + (JSON.stringify(value)?.length ?? 0);
  }
  laterFieldSizes.set(item, size);
  return size;
}

/**
 * Approximate stored size of an item, dominated by image data, text and paths; each path of an icon also counts as an
 * element to draw, and fields this version does not know count with what they hold.
 */
export function itemSize(item: Item): number {
  const later = laterFieldsSize(item);
  if (item.kind === "icon") return item.path.length + item.evenOddPath.length + (1 + iconPathCount(item)) * ITEM_OVERHEAD_BYTES + later;
  const content =
    item.kind === "image" ? item.src : item.kind === "ink" ? item.path : item.kind === "connector" ? (item.label ?? "") : item.text;
  const runs = isFormattable(item) && item.runs ? item.runs.reduce((sum, run) => sum + runSize(run), 0) : 0;
  return content.length + runs + ITEM_OVERHEAD_BYTES + later;
}

/**
 * Returns `items` unchanged when within the per-board limits, otherwise the leading items that fit. Image data shared
 * by several images counts once, as the board stores it once.
 */
export function withinBoardLimits(items: Item[]): Item[] {
  let bytes = 0;
  const images = new Set<string>();
  for (let index = 0; index < items.length; index++) {
    const item = items[index];
    const shared = item.kind === "image" && images.has(item.src);
    if (item.kind === "image") images.add(item.src);
    bytes += shared ? ITEM_OVERHEAD_BYTES : itemSize(item);
    if (index >= MAX_BOARD_ITEMS || bytes > MAX_BOARD_BYTES) return items.slice(0, index);
  }
  return items;
}

export function boardName(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, MAX_NAME) : fallback;
}


type FieldsOf<K extends Item["kind"]> = { [F in keyof Required<Extract<Item, { kind: K }>>]: true };
const BOXED = { id: true, x: true, y: true, w: true, h: true, angle: true, locked: true, group: true } as const;
const LABELLED = { text: true, color: true, fontSize: true, font: true, typeface: true, runs: true } as const;
const OUTLINED = { lineColor: true, lineWidth: true, lineStyle: true } as const;

/** Every field of every kind of item; a new kind or field does not compile until it is added here. */
export const ITEM_FIELDS: { [K in Item["kind"]]: FieldsOf<K> } = {
  sticky: { kind: true, ...BOXED, ...LABELLED },
  text: { kind: true, ...BOXED, ...LABELLED },
  shape: { kind: true, shape: true, ...BOXED, ...LABELLED, ...OUTLINED, fillOpacity: true },
  frame: { kind: true, ...BOXED, text: true, color: true, ...OUTLINED, fillOpacity: true, order: true },
  ink: { kind: true, ...BOXED, path: true, vw: true, vh: true, color: true, width: true },
  image: { kind: true, ...BOXED, src: true },
  icon: { kind: true, ...BOXED, path: true, evenOddPath: true, vx: true, vy: true, vw: true, vh: true, color: true },
  connector: { kind: true, id: true, from: true, to: true, color: true, locked: true, route: true, ends: true, label: true, runs: true, labelAt: true },
};
