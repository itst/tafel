import { mkdirSync, writeFileSync } from "node:fs";

const f = (n) => String(Math.round(n * 10) / 10);

/** Collects one board's items; ids are readable (`<slug>-<n>`) so findings can name them. */
export class Board {
  constructor(slug, name, source, stresses) {
    Object.assign(this, { slug, name, source, stresses, items: [], n: 0 });
  }
  id(tag) {
    this.n += 1;
    return `${this.slug.slice(0, 24)}-${tag ? `${tag}-` : ""}${this.n}`.slice(0, 64);
  }
  push(item) {
    this.items.push(item);
    return item.id;
  }
  shape(x, y, w, h, text, o = {}) {
    return this.push({ id: this.id(o.tag), kind: "shape", shape: o.shape ?? "rect", x, y, w, h, text, color: o.color ?? "#bbdefb", fontSize: o.size ?? 16, ...(o.group ? { group: o.group } : {}), ...(o.fillOpacity ? { fillOpacity: o.fillOpacity } : {}), ...(o.font ? { font: o.font } : {}) });
  }
  ellipse(x, y, w, h, text, o = {}) {
    return this.shape(x, y, w, h, text, { ...o, shape: "ellipse" });
  }
  sticky(x, y, w, h, text, o = {}) {
    return this.push({ id: this.id(o.tag), kind: "sticky", x, y, w, h, text, color: o.color ?? "#fff176", fontSize: o.size ?? 18 });
  }
  text(x, y, w, h, text, o = {}) {
    return this.push({ id: this.id(o.tag), kind: "text", x, y, w, h, text, color: o.color ?? "#212121", fontSize: o.size ?? 16, ...(o.font ? { font: o.font } : {}) });
  }
  frame(x, y, w, h, text, o = {}) {
    return this.push({ id: this.id(o.tag), kind: "frame", x, y, w, h, text, color: o.color ?? "#eceff1" });
  }
  /** Ink from absolute polyline/curve commands: `segments` is a list of point lists, each drawn as M p0 L p1 L p2 …; `curves` adds raw Q runs. */
  inkPath(x, y, w, h, path, o = {}) {
    return this.push({ id: this.id(o.tag), kind: "ink", x, y, w, h, path, vw: o.vw ?? w, vh: o.vh ?? h, color: o.color ?? "#212121", width: o.width ?? 2 });
  }
  /** A stroke through absolute points, boxed like the pen tool (padded by `pad`). */
  stroke(points, o = {}) {
    const pad = o.pad ?? 4;
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const x = Math.min(...xs) - pad;
    const y = Math.min(...ys) - pad;
    const w = Math.max(...xs) + pad - x;
    const h = Math.max(...ys) + pad - y;
    const path = points.map((p, i) => `${i ? "L" : "M"}${f(p[0] - x)} ${f(p[1] - y)}`).join("");
    return this.inkPath(x, y, w, h, path, o);
  }
  diamond(x, y, w, h, o = {}) {
    const p = 3;
    return this.inkPath(x - p, y - p, w + 2 * p, h + 2 * p, `M${f(w / 2 + p)} ${p}L${f(w + p)} ${f(h / 2 + p)}L${f(w / 2 + p)} ${f(h + p)}L${p} ${f(h / 2 + p)}L${f(w / 2 + p)} ${p}`, o);
  }
  stickFigure(x, y, o = {}) {
    const path = "M18 15Q18 3 30 3Q42 3 42 15Q42 27 30 27Q18 27 18 15M30 27L30 70M10 42L50 42M30 70L12 105M30 70L48 105";
    return this.inkPath(x, y, 60, 110, path, o);
  }
  /** Zero-size point a connector can end at (what users do for lifelines, junctions and bones). */
  anchor(x, y, o = {}) {
    return this.push({ id: this.id(o.tag ?? "pt"), kind: "text", x, y, w: o.w ?? 0, h: o.h ?? 0, text: "", color: "#212121", fontSize: 16 });
  }
  link(from, to, o = {}) {
    return this.push({
      id: this.id("c"),
      kind: "connector",
      from,
      to,
      color: o.color ?? "#546e7a",
      ...(o.route && o.route !== "straight" ? { route: o.route } : {}),
      ...(o.ends && o.ends !== "end" ? { ends: o.ends } : {}),
      ...(o.label !== undefined ? { label: o.label } : {}),
    });
  }
  /** Title and the reasons this board is in the collection, above the diagram, like the templates' header. */
  finish() {
    const boxes = this.items.filter((i) => i.kind !== "connector");
    const minX = Math.min(...boxes.map((b) => b.x));
    const minY = Math.min(...boxes.map((b) => (b.kind === "frame" ? b.y - 30 : b.y)));
    const header = [
      { id: `${this.slug.slice(0, 24)}-title`, kind: "text", x: minX, y: minY - 190, w: 1400, h: 50, text: this.name, color: "#212121", fontSize: 36 },
      { id: `${this.slug.slice(0, 24)}-why`, kind: "text", x: minX, y: minY - 130, w: 1400, h: 90, text: `${this.source}\nStresses: ${this.stresses}`, color: "#757575", fontSize: 16 },
    ];
    return { format: "tafel", version: 1, name: this.name, items: [...header, ...this.items] };
  }
}

export function writeBoards(dir, boards) {
  mkdirSync(dir, { recursive: true });
  boards.forEach((board, index) => {
    const file = `${String(index + 1).padStart(2, "0")}-${board.slug}.tafel.json`;
    writeFileSync(`${dir}/${file}`, JSON.stringify(board.finish(), null, 1));
    board.file = file;
  });
}

/** Deterministic pseudo-random numbers, so regenerated boards are identical. */
export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * A UML-style sequence diagram: header boxes, 2 px lifelines and zero-size anchors per message.
 * `messages`: [fromIndex, toIndex, label] or [i, i, label] for a self-message.
 */
export function sequence(b, x0, y0, participants, messages, o = {}) {
  const gap = o.gap ?? 340;
  const step = o.step ?? 110;
  const height = 120 + messages.length * step;
  const xs = participants.map((name, i) => {
    const x = x0 + i * gap;
    b.shape(x, y0, 200, 64, name, { color: o.color ?? "#e1bee7" });
    b.shape(x + 99, y0 + 64, 2, height, "", { color: "#bdbdbd" });
    return x + 100;
  });
  messages.forEach(([from, to, label, extra], i) => {
    const y = y0 + 120 + i * step;
    if (from === to) {
      const a = b.anchor(xs[from], y);
      const z = b.anchor(xs[from], y + step * 0.6);
      b.link(a, z, { route: "angled", label });
      return;
    }
    const a = b.anchor(xs[from], y);
    const z = b.anchor(xs[to], y);
    b.link(a, z, { label, ...extra });
    if (extra?.back) b.link(z, a, { label: extra.back });
  });
}
