import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";

export const INK = "#212121";
export const GREY = "#757575";

const round = (n) => Math.round(n * 10) / 10;
const FORMATS = { "**": "bold", __: "italic", "~~": "strike" };

/** Reads `**bold**`, `__italic__` and `~~struck through~~` into a label's plain text and its runs. */
export function formatted(source) {
  const runs = [];
  const on = new Set();
  for (const part of source.split(/(\*\*|__|~~)/)) {
    if (part in FORMATS) {
      const format = FORMATS[part];
      if (!on.delete(format)) on.add(format);
    } else if (part !== "") {
      runs.push(on.size ? { insert: part, attributes: Object.fromEntries([...on].map((format) => [format, true])) } : { insert: part });
    }
  }
  const text = runs.map((run) => run.insert).join("");
  return runs.some((run) => run.attributes) ? { text, runs } : { text };
}

/** The style options items share with Tafel's own fields, left out where they are not given. */
function looks({ font, angle, group, lineColor, lineWidth, lineStyle, fillOpacity }) {
  const fonts = font === "mono" ? { font } : font ? { typeface: font } : {};
  const turned = angle ? ((Math.round(angle) % 360) + 360) % 360 : 0;
  const rest = { group, lineColor, lineWidth, lineStyle, fillOpacity };
  return { ...fonts, ...(turned ? { angle: turned } : {}), ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)) };
}

/** Collects one board's items. Ids are `<slug>-<n>`, so building a board again changes nothing. */
export class Board {
  constructor(slug, name) {
    Object.assign(this, { slug, name, items: [] });
  }
  push(item) {
    const id = `${this.slug}-${this.items.length + 1}`;
    this.items.push({ id, ...item });
    return id;
  }
  /** Title and source, like the heading of a board someone made by hand. */
  heading(x, y, w, source, o = {}) {
    this.text(x, y, w, 60, `**${o.title ?? this.name}**`, { size: 40, font: o.font });
    this.text(x, y + (o.gap ?? 62), w, 60, source, { size: 18, color: GREY, font: o.font });
  }
  shape(x, y, w, h, text, o = {}) {
    return this.push({ kind: "shape", shape: o.shape ?? "rect", x, y, w, h, ...formatted(text), color: o.color ?? "#ffffff", fontSize: o.size ?? 20, ...looks(o) });
  }
  sticky(x, y, w, h, text, o = {}) {
    return this.push({ kind: "sticky", x, y, w, h, ...formatted(text), color: o.color ?? "#fff176", fontSize: o.size ?? 22, ...looks(o) });
  }
  text(x, y, w, h, text, o = {}) {
    return this.push({ kind: "text", x, y, w, h, ...formatted(text), color: o.color ?? INK, fontSize: o.size ?? 20, ...looks(o) });
  }
  frame(x, y, w, h, text, o = {}) {
    return this.push({ kind: "frame", x, y, w, h, text, color: o.color ?? "#ffffff", fillOpacity: 1, ...looks(o) });
  }
  icon(x, y, size, { path = "", evenOddPath = "" }, color, o = {}) {
    return this.push({ kind: "icon", x, y, w: size, h: size, path, evenOddPath, vx: 0, vy: 0, vw: 24, vh: 24, color, ...looks(o) });
  }
  /** A pen stroke through `points`, smoothed the way a hand would draw it. */
  pen(points, o = {}) {
    const pad = 4;
    const x = Math.min(...points.map((p) => p[0])) - pad;
    const y = Math.min(...points.map((p) => p[1])) - pad;
    const w = Math.max(...points.map((p) => p[0])) + pad - x;
    const h = Math.max(...points.map((p) => p[1])) + pad - y;
    const at = ([px, py]) => `${round(px - x)} ${round(py - y)}`;
    let path = `M${at(points[0])}`;
    for (let i = 1; i < points.length - 1; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const end = i === points.length - 2 ? b : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      path += `Q${at(a)} ${at(end)}`;
    }
    if (points.length === 2) path += `L${at(points[1])}`;
    return this.push({ kind: "ink", x: round(x), y: round(y), w: round(w), h: round(h), path, vw: round(w), vh: round(h), color: o.color ?? INK, width: o.width ?? 3 });
  }
  link(from, to, o = {}) {
    const { text, runs } = formatted(o.label ?? "");
    return this.push({
      kind: "connector",
      from,
      to,
      color: o.color ?? "#546e7a",
      ...(o.route ? { route: o.route } : {}),
      ...(o.ends ? { ends: o.ends } : {}),
      ...(text ? { label: text } : {}),
      ...(runs ? { runs } : {}),
      ...(o.labelAt !== undefined ? { labelAt: o.labelAt } : {}),
    });
  }
  /** A point of no size a connector can end at, such as a message on a lifeline. */
  anchor(x, y) {
    return this.push({ kind: "text", x, y, w: 0, h: 0, text: "", color: INK, fontSize: 16 });
  }
}

/** `[x, y]` turned by `degrees` clockwise around `[cx, cy]`. */
export function turn([x, y], degrees, [cx, cy]) {
  const a = (degrees * Math.PI) / 180;
  return [cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a)];
}

/** Writes every board to `dir`, and removes boards that are no longer part of the gallery. */
export function writeBoards(dir, boards) {
  mkdirSync(dir, { recursive: true });
  const files = new Map(boards.map((board) => [`${board.slug}.tafel.json`, board]));
  for (const file of readdirSync(dir)) if (file.endsWith(".tafel.json") && !files.has(file)) rmSync(`${dir}/${file}`);
  for (const [file, { name, items }] of files) writeFileSync(`${dir}/${file}`, `${JSON.stringify({ format: "tafel", version: 1, name, items }, null, 1)}\n`);
}
