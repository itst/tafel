import type { Point } from "../board/model";

export const SVG_NS = "http://www.w3.org/2000/svg";

export type Attrs = Record<string, string | number>;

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
