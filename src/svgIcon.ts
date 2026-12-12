import type { Box } from "./model";

export const SVG_TYPE = "image/svg+xml";
export const MAX_ICON_PATH = 200_000;
export const MAX_ICON_PATHS = 500;

/** What an icon is drawn from: path data by fill rule, one path per line, and the one color they share. */
export type IconSource = { path: string; evenOddPath: string; color: string; viewBox?: Box };

type Attribute = { name: string; value: string; start: number; end: number };
type Tag = { name: string; attributes: Attribute[]; closing: boolean; empty: boolean; start: number; end: number };
type Paint = { fill: string; rule: string };

const ICON_PATHS = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE.,+\- ]*(?:\n[Mm][MmLlHhVvCcSsQqTtAaZz0-9eE.,+\- ]*)*$/;
const DECLARATION = /﻿?(?:<\?xml\s[^<>]*\?>)?/y;
const BLANKS = /(?:\s+|<!--[\s\S]*?-->)*/y;
const PROLOG = /﻿?(?:\s+|<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^[>]*(?:\[[\s\S]*?\]\s*)?>)*/y;
const TAG_START = /<(\/?)([A-Za-z][\w:.-]*)/y;
const TAG_END = /\s*(\/?)>/y;
const ATTRIBUTE = /\s+([A-Za-z_:][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
const IGNORED_ATTRIBUTE = /^(?:xmlns(?::.+)?|version|id|class|role|focusable|clip-rule|data-.+|aria-.+)$/;
const ROOT_ATTRIBUTES: ReadonlySet<string> = new Set(["x", "y", "width", "height", "viewBox"]);
const LENGTH = /^(\d+(?:\.\d*)?|\.\d+)(px|pt)?$/;
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const PX_PER_PT = 4 / 3;

/** Path data in the form icons store it: lines of plain path commands and numbers, each starting with a move. Empty is valid. */
const isIconPath = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_ICON_PATH && (value === "" || ICON_PATHS.test(value));

/** The single paths in an icon's path data. */
export const iconPaths = (data: string): string[] => (data === "" ? [] : data.split("\n"));

/** How many paths an icon draws, under both fill rules. */
export const iconPathCount = (icon: Pick<IconSource, "path" | "evenOddPath">): number =>
  iconPaths(icon.path).length + iconPaths(icon.evenOddPath).length;

/** Whether both fields hold checked path data, together of at least one and at most `MAX_ICON_PATHS` paths. */
export function hasIconPaths(icon: { path?: unknown; evenOddPath?: unknown }): boolean {
  const { path, evenOddPath } = icon;
  if (!isIconPath(path) || !isIconPath(evenOddPath)) return false;
  const count = iconPathCount({ path, evenOddPath });
  return count > 0 && count <= MAX_ICON_PATHS;
}

function matchAt(pattern: RegExp, source: string, at: number): RegExpExecArray | null {
  pattern.lastIndex = at;
  return pattern.exec(source);
}

const skip = (pattern: RegExp, source: string, at: number): number => at + (matchAt(pattern, source, at)?.[0].length ?? 0);

/** The tag starting exactly at `start`, or undefined if there is none or it is malformed. */
function tagAt(source: string, start: number): Tag | undefined {
  const opening = matchAt(TAG_START, source, start);
  if (!opening) return undefined;
  const attributes: Attribute[] = [];
  let at = start + opening[0].length;
  for (let match = matchAt(ATTRIBUTE, source, at); match; match = matchAt(ATTRIBUTE, source, at)) {
    attributes.push({ name: match[1], value: match[2] ?? match[3], start: at, end: at + match[0].length });
    at += match[0].length;
  }
  const ending = matchAt(TAG_END, source, at);
  if (!ending || new Set(attributes.map(({ name }) => name)).size < attributes.length) return undefined;
  const closing = opening[1] !== "";
  const empty = ending[1] !== "";
  if (closing && (empty || attributes.length > 0)) return undefined;
  return { name: opening[2], attributes, closing, empty, start, end: at + ending[0].length };
}

const valueOf = (tag: Tag, name: string): string | undefined => tag.attributes.find((attribute) => attribute.name === name)?.value.trim();

/** A length in user units; undefined for percentages, other units and sizes that are not positive. */
function lengthOf(value: string | undefined): number | undefined {
  const match = LENGTH.exec(value ?? "");
  const length = match ? Number(match[1]) * (match[2] === "pt" ? PX_PER_PT : 1) : 0;
  return length > 0 && Number.isFinite(length) ? length : undefined;
}

function declaredViewBox(root: Tag): Box | undefined {
  const parts = (valueOf(root, "viewBox") ?? "").split(/\s*,\s*|\s+/);
  if (parts.length !== 4 || !parts.every((part) => NUMBER.test(part))) return undefined;
  const [x, y, w, h] = parts.map(Number);
  return [x, y, w, h].every(Number.isFinite) && w > 0 && h > 0 ? { x, y, w, h } : undefined;
}

/** The area the root element shows: its view box, else its own size. */
function viewBoxOf(root: Tag): Box | undefined {
  const declared = declaredViewBox(root);
  if (declared) return declared;
  const w = lengthOf(valueOf(root, "width"));
  const h = lengthOf(valueOf(root, "height"));
  return w && h ? { x: 0, y: 0, w, h } : undefined;
}

/** A fill as `#rrggbb` or `none`; undefined for anything an icon cannot hold. */
function fillOf(value: string): string | undefined {
  if (value === "none") return value;
  if (value === "black" || value === "currentColor") return "#000000";
  if (/^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(value)) return `#${[...value.slice(1)].map((digit) => digit + digit).join("")}`.toLowerCase();
  return undefined;
}

/** How `tag` paints, starting from what it inherits; undefined if an attribute could change the drawing in another way. */
function paintOf(tag: Tag, inherited: Paint): Paint | undefined {
  const paint = { ...inherited };
  for (const { name, value } of tag.attributes) {
    if (name === "fill") {
      const fill = fillOf(value.trim());
      if (!fill) return undefined;
      paint.fill = fill;
    } else if (name === "fill-rule") {
      if (value !== "nonzero" && value !== "evenodd") return undefined;
      paint.rule = value;
    } else if (name === "stroke") {
      if (value !== "none") return undefined;
    } else if (!IGNORED_ATTRIBUTE.test(name) && !(tag.name === "svg" && ROOT_ATTRIBUTES.has(name)) && !(tag.name === "path" && name === "d")) {
      return undefined;
    }
  }
  return paint;
}

/**
 * Reads an SVG that is nothing but paths in one color, without a parser (Trusted Types forbid `DOMParser`).
 * Undefined at the first thing that is not known to be harmless and drawn the same from the result alone.
 */
export function readIcon(source: string): IconSource | undefined {
  const paths: Record<string, string[]> = { nonzero: [], evenodd: [] };
  const colors = new Set<string>();
  const open: { name: string; paint: Paint }[] = [];
  let root: Tag | undefined;
  let at = skip(BLANKS, source, skip(DECLARATION, source, 0));
  while (at < source.length) {
    const tag = tagAt(source, at);
    if (!tag) return undefined;
    if (tag.closing) {
      if (open.pop()?.name !== tag.name) return undefined;
    } else {
      const parent = open.at(-1);
      if (parent ? !["g", "path"].includes(tag.name) || parent.name === "path" : root || tag.name !== "svg") return undefined;
      const paint = paintOf(tag, parent?.paint ?? { fill: "#000000", rule: "nonzero" });
      if (!paint) return undefined;
      root ??= tag;
      const d = tag.name === "path" ? (valueOf(tag, "d") ?? "").replace(/\s+/g, " ") : "";
      if (d && paint.fill !== "none") {
        paths[paint.rule].push(d);
        colors.add(paint.fill);
      }
      if (!tag.empty) open.push({ name: tag.name, paint });
    }
    at = skip(BLANKS, source, tag.end);
  }
  const [color] = colors;
  const path = paths.nonzero.join("\n");
  const evenOddPath = paths.evenodd.join("\n");
  if (!root || open.length > 0 || colors.size !== 1 || !hasIconPaths({ path, evenOddPath })) return undefined;
  const viewBox = viewBoxOf(root);
  return { path, evenOddPath, color, ...(viewBox ? { viewBox } : {}) };
}

/**
 * `source` with its root element `side` wide or high, whichever is longer, so every browser can draw it as an image.
 * Undefined if it has no readable root element or that gives no size.
 */
export function sizedSvg(source: string, side: number): string | undefined {
  const root = tagAt(source, skip(PROLOG, source, 0));
  const viewBox = root?.name === "svg" ? viewBoxOf(root) : undefined;
  if (!root || !viewBox) return undefined;
  const declared = declaredViewBox(root) !== undefined;
  const scale = side / Math.max(viewBox.w, viewBox.h);
  const size = (length: number): number => Math.max(1, Math.round(length * scale));
  const kept = root.attributes
    .filter(({ name }) => name !== "width" && name !== "height" && (declared || name !== "viewBox"))
    .map(({ start, end }) => source.slice(start, end))
    .join("");
  const view = declared ? "" : ` viewBox="0 0 ${viewBox.w} ${viewBox.h}"`;
  return `${source.slice(0, root.start)}<svg${kept}${view} width="${size(viewBox.w)}" height="${size(viewBox.h)}"${root.empty ? "/" : ""}>${source.slice(root.end)}`;
}
