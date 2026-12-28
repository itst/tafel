import {
  boundsOf,
  boxFromPoints,
  clamp,
  containsBox,
  type Box,
  type ConnectorItem,
  type ConnectorRoute,
  type FrameItem,
  fillOpacityOf,
  FONT_SIZES,
  type ImageItem,
  type InkItem,
  type Item,
  MAX_LINE_WIDTH,
  MIN_FILL_OPACITY,
  newId,
  type Outlined,
  type Point,
  type ShapeKind,
} from "./model";
import { pathFromPoints } from "../canvas/svg";
import { isNumber, isPlainObject, point } from "./sanitize";

/**
 * An image item whose `src` is still empty, and the base64 bytes for it: a picture Conceptboard stored, or an icon
 * redrawn as SVG by `iconSvg` (type `image/svg+xml`), to be rasterised before use.
 */
export type PendingImage = { id: string; data: string; type: string };

export type ConvertedBoard = { name: unknown; items: Item[]; images: PendingImage[]; total: number };

type Fields = Record<string, unknown>;

const DEFAULT_TEXT_COLOR = "#212121";
const DEFAULT_LINE_COLOR = "#212121";
const ARROW_LENGTH = 14;
const ICON_SCALE = 2;
const MAX_ICON_SIDE = 512;
const SAFE_PATH = /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s+-]{1,20000}$/;
const SAFE_VIEW_BOX = /^-?[\d.]+(?:[\s,]+-?[\d.]+){3}$/;
const ARROW_ANGLE = Math.PI / 7;

/** True for the JSON a Conceptboard board download holds: `{ BOARD_NAME, ITEMS: { changes }, SNAPS: { images } }`. */
export function isConceptboardExport(data: unknown): boolean {
  return isPlainObject(data) && isPlainObject(data.ITEMS) && Array.isArray(data.ITEMS.changes);
}

/** `#rgb` and `#rrggbb` as `#rrggbb`; anything else (`transparent`, names, `rgba(…)`) gives `undefined`. */
export function hexColor(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase();
  return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
}

/** `color` drawn at `opacity` (0–1) over white, for see-through strokes Tafel draws opaque. */
export function overWhite(color: string, opacity: number): string {
  const channel = (offset: number): string => {
    const value = parseInt(color.slice(offset, offset + 2), 16);
    return Math.round(255 - (255 - value) * opacity)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`;
}

/** Conceptboard stores most numbers as strings ("48"). */
function numberOf(value: unknown, fallback: number): number {
  const parsed = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return isNumber(parsed, -Infinity, Infinity) ? parsed : fallback;
}

/**
 * A Conceptboard icon (`hs_svg`, its drawing in `iconJSON`) as a standalone SVG of `w` × `h` pixels, every path
 * filled with `color` the way Conceptboard tints icons. Only `path` elements whose `d` holds nothing but path
 * commands and numbers are kept, so the result carries no markup from the file; undefined when nothing is left.
 */
export function iconSvg(iconJSON: unknown, color: string, w: number, h: number): string | undefined {
  let icon: unknown;
  try {
    icon = typeof iconJSON === "string" ? JSON.parse(iconJSON) : undefined;
  } catch {
    return undefined;
  }
  if (!isPlainObject(icon) || icon.name !== "svg" || !isPlainObject(icon.attrs) || !Array.isArray(icon.childs)) return undefined;
  const viewBox = typeof icon.attrs.viewBox === "string" && SAFE_VIEW_BOX.test(icon.attrs.viewBox.trim()) ? icon.attrs.viewBox.trim() : undefined;
  const paths = icon.childs
    .filter(isPlainObject)
    .flatMap((child) => (child.name === "path" && isPlainObject(child.attrs) && typeof child.attrs.d === "string" ? [child.attrs.d] : []))
    .filter((d) => SAFE_PATH.test(d));
  if (!viewBox || paths.length === 0) return undefined;
  const size = (side: number): number => Math.max(1, Math.min(MAX_ICON_SIDE, Math.round(side * ICON_SCALE)));
  const body = paths.map((d) => `<path d="${d}" fill="${color}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${size(w)}" height="${size(h)}">${body}</svg>`;
}

/** The text of one run of rich text: its `t`, or a line break for `{ ln: 1 }` unless it ends its line. */
function runText(run: Fields, last: boolean): string {
  if (typeof run.t === "string") return run.t;
  return run.ln && !last ? "\n" : "";
}

/** The marker in front of each line of a nested block: bullets for `ul`, numbers for `ol`, nothing for `p`. */
function marker(block: Fields, index: number): string {
  if (block.ul) return "\u2022 ";
  if (block.ol) return `${index + 1}. `;
  return "";
}

/**
 * The lines of rich text: each paragraph is a list of runs `{ t }` or of blocks (`{ p }`, `{ ul }`, `{ ol }`) that
 * hold their own paragraphs in `root`, nested as deep as Conceptboard nests them.
 */
function richLines(root: unknown[], depth = 0): string[] {
  if (depth > 8) return [];
  return root.flatMap((paragraph): string[] => {
    if (!Array.isArray(paragraph)) return [];
    const parts = paragraph.filter(isPlainObject);
    const lines: string[] = [];
    let line: string | undefined;
    parts.forEach((part, index) => {
      if (Array.isArray(part.root)) {
        if (line !== undefined) lines.push(line);
        line = undefined;
        lines.push(...richLines(part.root, depth + 1).map((text, at) => (text === "" ? text : marker(part, at) + text)));
      } else {
        line = (line ?? "") + runText(part, index === parts.length - 1);
      }
    });
    if (line !== undefined) lines.push(line);
    return lines.length > 0 ? lines : [""];
  });
}

/** Conceptboard's rich text (`rt.root`, see `richLines`) or plain `text`, as plain text with line breaks. */
export function plainText(item: Fields): string {
  const rich = isPlainObject(item.rt) ? item.rt.root : undefined;
  if (Array.isArray(rich)) return richLines(rich).join("\n").replace(/\s+$/, "");
  return typeof item.text === "string" ? item.text : "";
}

/** Conceptboard shape names (`hs_rect`, `hs_otria`…) and the Tafel shape for each; the first match wins, rectangles for the rest. */
const SHAPE_NAMES: [RegExp, ShapeKind][] = [
  [/ellipse|circle|oval/i, "ellipse"],
  [/diamond|rhomb|decision/i, "diamond"],
  [/tria/i, "triangle"],
  [/cyl|database|storage/i, "cylinder"],
  [/chevron|step/i, "chevron"],
  [/callout|bubble|speech|comment/i, "speech"],
  [/cloud/i, "cloud"],
  [/star/i, "star"],
];

export function shapeOf(subtype: unknown): ShapeKind {
  const name = typeof subtype === "string" ? subtype : "";
  return SHAPE_NAMES.find(([pattern]) => pattern.test(name))?.[1] ?? "rect";
}

function boxOf(item: Fields): Box | undefined {
  const a = point(item.a);
  const b = point(item.b);
  return a && b ? boxFromPoints(a, b) : undefined;
}

const fontSizeOf = (item: Fields, fallback: number): number => clamp(Math.round(numberOf(item.ts, fallback)), FONT_SIZES[0], 400);

function pathPoints(item: Fields): Point[] {
  const path = isPlainObject(item.pa) && Array.isArray(item.pa.points) ? item.pa.points : [];
  return path.map(point).filter((p): p is Point => p !== undefined);
}

/** The two strokes of an arrowhead whose tip is `tip`, pointing away from `from`. */
function arrowHead(from: Point, tip: Point, length: number): Point[][] {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
  const wing = (side: number): Point => ({
    x: tip.x - length * Math.cos(angle + side * ARROW_ANGLE),
    y: tip.y - length * Math.sin(angle + side * ARROW_ANGLE),
  });
  return [[wing(1), tip, wing(-1)]];
}

const straightPath = (points: Point[]): string =>
  points.map((p, index) => `${index === 0 ? "M" : "L"}${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`).join("");

/** An ink stroke through board-space `strokes`, sized like the pen tool's strokes (bounds plus the stroke width). */
function inkOf(strokes: { points: Point[]; smooth: boolean }[], color: string, width: number): InkItem | undefined {
  const all = strokes.flatMap((stroke) => stroke.points);
  const bounds = boundsOf(all.map((p) => ({ ...p, w: 0, h: 0 })));
  if (!bounds) return undefined;
  const x = bounds.x - width;
  const y = bounds.y - width;
  const w = bounds.w + width * 2;
  const h = bounds.h + width * 2;
  const local = (p: Point): Point => ({ x: p.x - x, y: p.y - y });
  const path = strokes
    .map(({ points, smooth }) => (smooth ? pathFromPoints(points.map(local)) : straightPath(points.map(local))))
    .join("");
  return { id: newId(), kind: "ink", x, y, w, h, vw: w, vh: h, path, color, width };
}

function routeOf(type: unknown): ConnectorRoute {
  if (type === "straight") return "straight";
  if (type === "curve" || type === "curved" || type === "rounded") return "rounded";
  return "angled";
}

/** Which ends of a line carry arrowheads; `la` is `none`, `start`, `end` or `both`. */
function arrowEnds(item: Fields): { start: boolean; end: boolean } {
  const ends = typeof item.la === "string" ? item.la : "none";
  return { start: ends === "start" || ends === "both", end: ends === "end" || ends === "both" };
}

function convertLine(item: Fields, ids: Map<string, string>): Item | undefined {
  const color = hexColor(item.lc) ?? DEFAULT_LINE_COLOR;
  const links = Array.isArray(item.conn) ? item.conn.filter(isPlainObject) : [];
  const linked = (role: string): string | undefined => {
    const link = links.find((entry) => entry.att === role);
    return typeof link?.id === "string" ? ids.get(link.id) : undefined;
  };
  const source = linked("source");
  const target = linked("target");
  const { start, end } = arrowEnds(item);
  if (source && target) {
    const ends = start && end ? "both" : start || end ? undefined : "none";
    const [from, to] = start && !end ? [target, source] : [source, target];
    const route = routeOf(item.ct);
    const connector: ConnectorItem = { id: newId(), kind: "connector", from, to, color };
    return { ...connector, ...(route === "straight" ? {} : { route }), ...(ends ? { ends } : {}) };
  }
  const a = point(item.a);
  const b = point(item.b);
  if (!a || !b) return undefined;
  const width = clamp(numberOf(item.lw, 2), 0.5, 100);
  const points = [a, ...pathPoints(item), b];
  const smooth = item.ct === "curve" || item.ct === "curved";
  const length = Math.max(ARROW_LENGTH, width * 3);
  const heads = [
    ...(start ? arrowHead(points[1], a, length) : []),
    ...(end ? arrowHead(points[points.length - 2], b, length) : []),
  ];
  return inkOf([{ points, smooth }, ...heads.map((head) => ({ points: head, smooth: false }))], color, width);
}

function convertFreeLine(item: Fields): InkItem | undefined {
  const start = point(item.a);
  const points = [...(start ? [start] : []), ...pathPoints(item)];
  const color = hexColor(item.lc) ?? DEFAULT_LINE_COLOR;
  const opacity = clamp(numberOf(item.lo, 100) / 100, 0, 1);
  return inkOf([{ points, smooth: true }], overWhite(color, opacity), clamp(numberOf(item.lw, 3), 0.1, 100));
}

/** The outline of a shape or section: its width `lw`, color `sc` and style `ls`. What is missing keeps Tafel's usual look. */
function outlineFields(item: Fields): Outlined {
  const width = numberOf(item.lw, -1);
  const color = hexColor(item.sc);
  return {
    ...(width < 0 ? {} : { lineWidth: Math.min(width, MAX_LINE_WIDTH) }),
    ...(color ? { lineColor: color } : {}),
    ...(typeof item.ls === "string" && /dash|dot/i.test(item.ls) ? { lineStyle: "dashed" } : {}),
  };
}

/** The title of a section (`outline`, as a boolean or text), which is in `title` or else its only text; undefined for other shapes. */
function sectionTitle(item: Fields, text: string): string | undefined {
  if (item.outline !== true && item.outline !== "true") return undefined;
  if (typeof item.title === "string") return text.trim() === "" ? item.title : undefined;
  return text.trim().replace(/\s*\n\s*/g, " ");
}

function convertBox(item: Fields, id: string, images: Map<string, Fields>, pending: PendingImage[]): Item | undefined {
  const box = boxOf(item);
  if (!box) return undefined;
  const base = { id, ...box };
  const text = plainText(item);
  switch (item.type) {
    case "hybridShape": {
      const fill = hexColor(item.fc);
      if (item.subtype === "hs_svg") {
        const svg = iconSvg(item.iconJSON, fill ?? DEFAULT_TEXT_COLOR, box.w, box.h);
        if (!svg) return undefined;
        pending.push({ id, data: btoa(svg), type: "image/svg+xml" });
        const icon: ImageItem = { ...base, kind: "image", src: "" };
        return icon;
      }
      if (numberOf(item.fo, 100) === 0 && numberOf(item.lw, 1) === 0 && text.trim() !== "") {
        return { ...base, kind: "text", text, color: hexColor(item.tc) ?? DEFAULT_TEXT_COLOR, fontSize: fontSizeOf(item, 18) };
      }
      const title = sectionTitle(item, text);
      if (title !== undefined) {
        const opacity = clamp(numberOf(item.fo, 100) / 100, MIN_FILL_OPACITY, 1);
        const frame: FrameItem = { ...base, kind: "frame", text: title, color: fill ?? "#ffffff", fillOpacity: opacity, ...outlineFields(item) };
        return frame;
      }
      if (item.subtype === "hs_note") {
        return { ...base, kind: "sticky", text, color: fill ?? "#fff176", fontSize: fontSizeOf(item, 18) };
      }
      const opacity = fill ? clamp(numberOf(item.fo, 100) / 100, MIN_FILL_OPACITY, 1) : MIN_FILL_OPACITY;
      return {
        ...base,
        kind: "shape",
        shape: shapeOf(item.subtype),
        text,
        color: fill ?? "#ffffff",
        fontSize: fontSizeOf(item, 18),
        ...(opacity < 1 ? { fillOpacity: opacity } : {}),
        ...outlineFields(item),
      };
    }
    case "textBlock":
      return { ...base, kind: "text", text, color: hexColor(item.tc) ?? DEFAULT_TEXT_COLOR, fontSize: fontSizeOf(item, 24) };
    case "image": {
      const snap = typeof item.src === "string" ? images.get(item.src) : undefined;
      if (!snap || typeof snap.rawData !== "string") return undefined;
      pending.push({ id, data: snap.rawData, type: typeof snap.mimeType === "string" ? snap.mimeType : "" });
      const image: ImageItem = { ...base, kind: "image", src: "" };
      return image;
    }
    default:
      return undefined;
  }
}

/**
 * Turns a Conceptboard board download into Tafel items, back to front. Sticky notes, shapes, text, pen strokes,
 * lines and images are kept; lines joining two items become connectors, other lines become ink with drawn
 * arrowheads. Rotation, widths of connectors, text colors on notes and shapes, and shape kinds Tafel lacks (hexagons,
 * documents…, drawn as rectangles) are lost, and so are tables. Sections (see `sectionTitle`) become frames
 * named after them, see-through borderless shapes become text in their text color, and icons (`hs_svg`) become
 * images. Image items come back with an empty `src`, to be filled from `images` once decoded; nothing here is
 * validated yet. Groups and settings are not items and are left out of `total`.
 */
export function convertConceptboard(data: unknown): ConvertedBoard {
  const root = data as { BOARD_NAME?: unknown; ITEMS: { changes: unknown[] }; SNAPS?: unknown };
  const snaps = isPlainObject(root.SNAPS) && Array.isArray(root.SNAPS.images) ? root.SNAPS.images.filter(isPlainObject) : [];
  const images = new Map(snaps.flatMap((snap) => (typeof snap.id === "string" ? [[snap.id, snap] as const] : [])));
  const live = root.ITEMS.changes
    .filter(isPlainObject)
    .filter((item) => item.del === null || item.del === undefined || item.del === false)
    .map((item, index) => ({ item, index, z: numberOf(item.z, 0) }))
    .sort((p, q) => p.z - q.z || p.index - q.index)
    .map(({ item }) => item);
  const ids = new Map<string, string>();
  const pending: PendingImage[] = [];
  const boxes = new Map<Fields, Item>();
  for (const item of live) {
    if (item.type === "line" || item.type === "freeLine") continue;
    const id = newId();
    const converted = convertBox(item, id, images, pending);
    if (!converted) continue;
    boxes.set(item, converted);
    if (typeof item.id === "string") ids.set(item.id, id);
  }
  const items = live.flatMap((item): Item[] => {
    const converted =
      item.type === "line" ? convertLine(item, ids) : item.type === "freeLine" ? convertFreeLine(item) : boxes.get(item);
    return converted ? [converted] : [];
  });
  const total = root.ITEMS.changes.filter((item) => !isPlainObject(item) || (item.type !== "group" && item.type !== "setting")).length;
  return { name: root.BOARD_NAME, items: withBackdropsAsFrames(items), images: pending, total };
}

/**
 * Unlabelled shapes that fully contain items stacked above them, used in Conceptboard as backdrops for areas,
 * become frames: Tafel draws connectors below items, so a backdrop shape would hide every connector on it.
 */
export function withBackdropsAsFrames(items: Item[]): Item[] {
  return items.map((item, index) => {
    if (item.kind !== "shape" || item.text.trim() !== "") return item;
    const holds = items.slice(index + 1).some((other) => other.kind !== "connector" && other.kind !== "frame" && containsBox(item, other) && other.w * other.h < item.w * item.h);
    if (!holds) return item;
    const { lineWidth, lineColor, lineStyle } = item;
    const frame: FrameItem = {
      ...{ id: item.id, kind: "frame", x: item.x, y: item.y, w: item.w, h: item.h, text: "", color: item.color, fillOpacity: fillOpacityOf(item) },
      ...(lineWidth === undefined ? {} : { lineWidth }),
      ...(lineColor === undefined ? {} : { lineColor }),
      ...(lineStyle === undefined ? {} : { lineStyle }),
    };
    return frame;
  });
}

/** The image type `base64` data really holds, from its first bytes; Conceptboard labels JPEG photos `image/png`. */
export function sniffImageType(base64: string, declared: string): string {
  const head = atob(base64.slice(0, 16));
  const bytes = Array.from(head, (char) => char.charCodeAt(0));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && head.slice(1, 4) === "PNG") return "image/png";
  if (head.startsWith("GIF8")) return "image/gif";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "image/webp";
  return declared;
}
