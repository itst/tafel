import type { Box, Point, ShapeKind } from "./model";
import { t } from "../i18n";

/**
 * What a connector ends on: the item's box, the ellipse or diamond inscribed in it, or a polygon in the item's own
 * coordinates (0,0 at its top left).
 */
export type ConnectorOutline = "box" | "ellipse" | "diamond" | Point[];

/**
 * A shape drawn in a `w` × `h` box: `path` is its filled outline, `detail` an extra unfilled stroke (the cylinder's
 * near rim), `label` the area its text is fitted into, all in the item's own coordinates.
 */
export type ShapeGeometry = { path: string; detail?: string; label: Box; outline: ConnectorOutline };

/** What each shape is for, shown as its tooltip in the shape picker. */
export const SHAPE_TITLES: Record<ShapeKind, string> = {
  rect: t("Rectangle: steps, boxes, components (R)"),
  ellipse: t("Ellipse: start and end, states, clusters (O)"),
  triangle: t("Triangle: pyramids, levels, warnings"),
  diamond: t("Diamond: decisions, gateways, relationships"),
  cylinder: t("Cylinder: databases and storage"),
  chevron: t("Chevron: process steps and phases"),
  speech: t("Speech bubble: quotes, voices, personas"),
  cloud: t("Cloud: ideas, thoughts, the parking lot"),
  star: t("Star: highlights and favorites"),
};

/** The short name of a shape: its tooltip up to the colon. */
export const shapeName = (shape: ShapeKind): string => SHAPE_TITLES[shape].split(":")[0];

/** The picker's rows: three shapes each. */
export const SHAPE_ROWS: readonly { name: string; shapes: readonly ShapeKind[] }[] = [
  { name: t("Basic"), shapes: ["rect", "ellipse", "triangle"] },
  { name: t("Diagram"), shapes: ["diamond", "cylinder", "chevron"] },
  { name: t("Workshop"), shapes: ["speech", "cloud", "star"] },
];

export const SHAPE_CORNER_RADIUS = 10;
export const FRAME_CORNER_RADIUS = 6;
/** Where a speech bubble's body ends and its tail begins, as a share of its height. */
const SPEECH_BODY = 0.78;
const STAR_INNER = 0.5;
const CLOUD_BUMPS = 9;
const CLOUD_BUMP_RADIUS = 0.14;

const n = (value: number): number => Math.round(value * 100) / 100;
const polygonPath = (points: Point[]): string => `M${points.map((p) => `${n(p.x)} ${n(p.y)}`).join("L")}Z`;
const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w: Math.max(0, w), h: Math.max(0, h) });

/** A rounded rectangle whose bottom edge may carry a tail (`tail`: the points between its bottom-right and bottom-left corners). */
function roundedPath(w: number, h: number, radius: number, tail: Point[] = []): string {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const arc = (x: number, y: number): string => `A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y)}`;
  return [
    `M${n(r)} 0H${n(w - r)}`,
    arc(w, r),
    `V${n(h - r)}`,
    arc(w - r, h),
    ...tail.map((p) => `L${n(p.x)} ${n(p.y)}`),
    `H${n(r)}`,
    arc(0, h - r),
    `V${n(r)}`,
    arc(r, 0),
    "Z",
  ].join("");
}

/** The points of a five-pointed star, scaled so its points touch every side of the box. */
export function starPoints(w: number, h: number): Point[] {
  const unit = Array.from({ length: 10 }, (_, i) => {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const radius = i % 2 === 0 ? 1 : STAR_INNER;
    return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
  });
  const left = Math.min(...unit.map((p) => p.x));
  const top = Math.min(...unit.map((p) => p.y));
  const width = Math.max(...unit.map((p) => p.x)) - left;
  const height = Math.max(...unit.map((p) => p.y)) - top;
  return unit.map((p) => ({ x: ((p.x - left) / width) * w, y: ((p.y - top) / height) * h }));
}

/**
 * A cloud: `bumps` circles of radius `bump` (a share of the box) on a ring, joined where neighbours cross, so the bumps
 * touch every side of the box. Elliptical arcs scale with the box, so a wide cloud gets wide bumps. Icons use fewer,
 * bigger bumps, which stay visible at 20 px.
 */
export function cloudPath(w: number, h: number, bumps = CLOUD_BUMPS, bump = CLOUD_BUMP_RADIUS): string {
  const ring = 0.5 - bump;
  const half = Math.PI / bumps;
  const valley = ring * Math.cos(half) + Math.sqrt(bump * bump - (ring * Math.sin(half)) ** 2);
  const at = (radius: number, angle: number): Point => ({ x: (0.5 + radius * Math.cos(angle)) * w, y: (0.5 + radius * Math.sin(angle)) * h });
  const offset = -Math.PI / 2;
  const opening = Math.atan2(valley * Math.sin(half), valley * Math.cos(half) - ring);
  const large = opening > Math.PI / 2 ? 1 : 0;
  const start = at(valley, offset - half);
  const arcs = Array.from({ length: bumps }, (_, i) => {
    const end = at(valley, offset + half + (2 * i * Math.PI) / bumps);
    return `A${n(bump * w)} ${n(bump * h)} 0 ${large} 1 ${n(end.x)} ${n(end.y)}`;
  });
  return `M${n(start.x)} ${n(start.y)}${arcs.join("")}Z`;
}

/** Height of the cylinder's elliptical rims (half of each rim). */
const rimOf = (w: number, h: number): number => Math.min(h * 0.15, w * 0.15);

/** The outline, label area and connector outline of `shape` drawn in a `w` × `h` box; `radius` rounds rectangle corners. */
export function shapeGeometry(shape: ShapeKind, w: number, h: number, radius = SHAPE_CORNER_RADIUS): ShapeGeometry {
  const full = box(0, 0, w, h);
  switch (shape) {
    case "rect":
      return { path: roundedPath(w, h, radius), label: full, outline: "box" };
    case "ellipse":
      return {
        path: `M0 ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 0 ${n(w)} ${n(h / 2)}A${n(w / 2)} ${n(h / 2)} 0 1 0 0 ${n(h / 2)}Z`,
        label: full,
        outline: "ellipse",
      };
    case "diamond":
      return {
        path: polygonPath([{ x: w / 2, y: 0 }, { x: w, y: h / 2 }, { x: w / 2, y: h }, { x: 0, y: h / 2 }]),
        label: box(w / 4, h / 4, w / 2, h / 2),
        outline: "diamond",
      };
    case "triangle": {
      const points = [{ x: w / 2, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
      return { path: polygonPath(points), label: box(w / 4, h * 0.42, w / 2, h * 0.54), outline: points };
    }
    case "cylinder": {
      const rim = rimOf(w, h);
      const arc = (x: number, y: number, sweep: 0 | 1): string => `A${n(w / 2)} ${n(rim)} 0 0 ${sweep} ${n(x)} ${n(y)}`;
      return {
        path: `M0 ${n(rim)}${arc(w, rim, 1)}V${n(h - rim)}${arc(0, h - rim, 1)}Z`,
        detail: `M0 ${n(rim)}${arc(w, rim, 0)}`,
        label: box(0, rim * 2, w, h - rim * 3),
        outline: "box",
      };
    }
    case "chevron": {
      const tip = Math.min(h / 2, w / 3);
      const points = [
        { x: 0, y: 0 },
        { x: w - tip, y: 0 },
        { x: w, y: h / 2 },
        { x: w - tip, y: h },
        { x: 0, y: h },
        { x: tip, y: h / 2 },
      ];
      return { path: polygonPath(points), label: box(tip, 0, w - tip * 2, h), outline: points };
    }
    case "speech": {
      const body = h * SPEECH_BODY;
      const tail = [
        { x: w * 0.4, y: body },
        { x: w * 0.16, y: h },
        { x: w * 0.24, y: body },
      ];
      return {
        path: roundedPath(w, body, radius, tail),
        label: box(0, 0, w, body),
        outline: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: body }, ...tail, { x: 0, y: body }],
      };
    }
    case "cloud":
      return { path: cloudPath(w, h), label: box(w * 0.17, h * 0.2, w * 0.66, h * 0.6), outline: "ellipse" };
    case "star": {
      const points = starPoints(w, h);
      return { path: polygonPath(points), label: box(w * 0.3, h * 0.36, w * 0.4, h * 0.4), outline: points };
    }
  }
}

/** Corners of the polygon that stands for an ellipse; its sides stay within a quarter of a percent of the curve. */
const ELLIPSE_CORNERS = 48;

/** `outline`, that of something `w` × `h` large, as a polygon. */
export function outlinePolygon(w: number, h: number, outline: ConnectorOutline): Point[] {
  if (Array.isArray(outline)) return outline;
  if (outline === "box") return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  if (outline === "diamond") return [{ x: w / 2, y: 0 }, { x: w, y: h / 2 }, { x: w / 2, y: h }, { x: 0, y: h / 2 }];
  return Array.from({ length: ELLIPSE_CORNERS }, (_, i) => {
    const angle = (2 * Math.PI * i) / ELLIPSE_CORNERS;
    return { x: (w / 2) * (1 + Math.cos(angle)), y: (h / 2) * (1 + Math.sin(angle)) };
  });
}

const CORNER_STEPS = 8;

/** A `w` × `h` box with corners rounded by `radius`, as a polygon. */
export function roundedCorners(w: number, h: number, radius: number): Point[] {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const centers = [{ x: w - r, y: h - r }, { x: r, y: h - r }, { x: r, y: r }, { x: w - r, y: r }];
  return centers.flatMap((middle, quarter) =>
    Array.from({ length: CORNER_STEPS + 1 }, (_, step) => {
      const angle = ((quarter + step / CORNER_STEPS) * Math.PI) / 2;
      return { x: middle.x + r * Math.cos(angle), y: middle.y + r * Math.sin(angle) };
    }),
  );
}

/** True when `p` lies inside `polygon` (even-odd rule). */
export function insidePolygon(polygon: Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The smallest `t > 0` where `origin + t·direction` crosses an edge of `polygon`, if any. */
export function polygonExit(polygon: Point[], origin: Point, direction: Point): number | undefined {
  let best: number | undefined;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[j];
    const edge = { x: polygon[i].x - a.x, y: polygon[i].y - a.y };
    const denominator = direction.x * edge.y - direction.y * edge.x;
    if (Math.abs(denominator) < 1e-12) continue;
    const ax = a.x - origin.x;
    const ay = a.y - origin.y;
    const t = (ax * edge.y - ay * edge.x) / denominator;
    const s = (ax * direction.y - ay * direction.x) / denominator;
    if (t > 1e-9 && s >= -1e-9 && s <= 1 + 1e-9 && (best === undefined || t < best)) best = t;
  }
  return best;
}

/** The index an arrow key moves to in a grid of `count` cells, `columns` wide; stays put at the edges. */
export function gridStep(index: number, key: string, count: number, columns: number): number {
  const next =
    key === "ArrowRight" ? (index % columns < columns - 1 ? index + 1 : index)
    : key === "ArrowLeft" ? (index % columns > 0 ? index - 1 : index)
    : key === "ArrowDown" ? index + columns
    : key === "ArrowUp" ? index - columns
    : index;
  return next >= 0 && next < count ? next : index;
}
