import { MAX_BOARD_BYTES, MAX_BOARD_ITEMS } from "../shared/protocol";
import { CONNECTOR_ROUTES, MAX_LINE_WIDTH, MIN_FILL_OPACITY, SHAPE_KINDS, type Item, type Point, type Run } from "./model";
import { FORMATS, isFormattable } from "./runs";
import { hasIconPaths, iconPathCount } from "./svgIcon";

const MAX_ID = 64;
const MAX_TEXT = 20_000;
const MAX_NAME = 200;
const MAX_PEER_NAME = 40;
const MAX_COORDINATE = 10_000_000;
const MAX_EXTENT = 1_000_000;
const MAX_PATH = 2_000_000;
const COLOR = /^#[0-9a-f]{6}$/i;
const INK_PATH = /^[MQLl0-9.\-e ]*$/;
export const IMAGE_TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);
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

/** Approximate stored size of an item, dominated by image data, text and paths; each path of an icon also counts as an element to draw. */
export function itemSize(item: Item): number {
  if (item.kind === "icon") return item.path.length + item.evenOddPath.length + (1 + iconPathCount(item)) * ITEM_OVERHEAD_BYTES;
  const content =
    item.kind === "image" ? item.src : item.kind === "ink" ? item.path : item.kind === "connector" ? (item.label ?? "") : item.text;
  const runs = isFormattable(item) && item.runs ? item.runs.reduce((sum, run) => sum + runSize(run), 0) : 0;
  return content.length + runs + ITEM_OVERHEAD_BYTES;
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

export function peerName(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, MAX_PEER_NAME) : undefined;
}

export function point(value: unknown): Point | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { x, y } = value as Record<string, unknown>;
  return isNumber(x, -MAX_COORDINATE, MAX_COORDINATE) && isNumber(y, -MAX_COORDINATE, MAX_COORDINATE) ? { x, y } : undefined;
}
