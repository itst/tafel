import { type BoxItem, type ConnectorEnds, DEFAULT_LINE_WIDTH, isOutlined, lineWidthOf, type Point } from "./model";
import { rotatePoint } from "./rotation";
import { ARROW_LENGTH, outlineBeforeTurning } from "../connectors/route";
import { FRAME_CORNER_RADIUS, outlinePolygon, roundedCorners, SHAPE_CORNER_RADIUS } from "./shapes";

const ARROW_WIDTH = 7;
/** Where SVG cuts a pointed corner of an outline off: at this many times half the line's width. */
const MITER_LIMIT = 4;
const EPSILON = 1e-6;

/** The line around `item` as a polygon on the board. */
function drawnOutline(item: BoxItem): Point[] {
  const outline = outlineBeforeTurning(item);
  const own = outline === "box" ? roundedCorners(item.w, item.h, item.kind === "frame" ? FRAME_CORNER_RADIUS : SHAPE_CORNER_RADIUS) : outlinePolygon(item.w, item.h, outline);
  const middle = { x: item.w / 2, y: item.h / 2 };
  return own.map((p) => {
    const { x, y } = item.angle ? rotatePoint(p, middle, item.angle) : p;
    return { x: item.x + x, y: item.y + y };
  });
}

/** The areas that a line `2 * reach` wide along the closed `outline` covers: one for each side and each corner. */
function strokeAreas(outline: Point[], reach: number): Point[][] {
  const corners = outline.filter((p, i) => {
    const next = outline[(i + 1) % outline.length];
    return Math.hypot(next.x - p.x, next.y - p.y) > EPSILON;
  });
  const normals = corners.map((p, i) => {
    const next = corners[(i + 1) % corners.length];
    const length = Math.hypot(next.x - p.x, next.y - p.y);
    return { x: (next.y - p.y) / length, y: (p.x - next.x) / length };
  });
  const beside = (p: Point, normal: Point, distance: number): Point => ({ x: p.x + normal.x * distance, y: p.y + normal.y * distance });
  return corners.flatMap((corner, i) => {
    const next = corners[(i + 1) % corners.length];
    const [before, after] = [normals.at(i - 1)!, normals[i]];
    const side = [beside(corner, after, reach), beside(next, after, reach), beside(next, after, -reach), beside(corner, after, -reach)];
    const outward = before.x * after.y - before.y * after.x < 0 ? -reach : reach;
    const spread = 1 + before.x * after.x + before.y * after.y;
    const pointed = spread > 0 && Math.sqrt(2 / spread) <= MITER_LIMIT;
    const tip = pointed ? [beside(corner, { x: before.x + after.x, y: before.y + after.y }, outward / spread)] : [];
    return [side, [corner, beside(corner, before, outward), ...tip, beside(corner, after, outward)]];
  });
}

/** The first and last place where the line from `origin` along `direction` (length 1) meets `polygon`, as distances from `origin`. */
function stretchAcross(polygon: Point[], origin: Point, direction: Point): [start: number, end: number] | undefined {
  const met: number[] = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length];
    const edge = { x: b.x - a.x, y: b.y - a.y };
    const denominator = direction.x * edge.y - direction.y * edge.x;
    if (Math.abs(denominator) < EPSILON) return;
    const [dx, dy] = [a.x - origin.x, a.y - origin.y];
    const along = (dx * direction.y - dy * direction.x) / denominator;
    if (along >= -EPSILON && along <= 1 + EPSILON) met.push((dx * edge.y - dy * edge.x) / denominator);
  });
  return met.length < 2 ? undefined : [Math.min(...met), Math.max(...met)];
}

/** How far the outline of `item` covers a line that ends on it at `end` and comes from `from`; 0 at the usual outline, which leaves arrow tips in sight. */
function coveredLength(item: BoxItem, end: Point, from: Point): number {
  const width = isOutlined(item) ? lineWidthOf(item) : 0;
  const length = Math.hypot(from.x - end.x, from.y - end.y);
  if (width <= DEFAULT_LINE_WIDTH || length === 0) return 0;
  const direction = { x: (from.x - end.x) / length, y: (from.y - end.y) / length };
  const stretches = strokeAreas(drawnOutline(item), width / 2).flatMap((area) => {
    const stretch = stretchAcross(area, end, direction);
    return stretch ? [stretch] : [];
  });
  let covered = 0;
  for (const [start, stop] of stretches.sort((a, b) => a[0] - b[0])) if (start <= covered + EPSILON) covered = Math.max(covered, stop);
  return covered;
}

/** `end` moved toward `from` to where the outline of `item` no longer covers it, at most half the way. */
function uncovered(item: BoxItem, end: Point, from: Point): Point {
  const covered = coveredLength(item, end, from);
  if (covered === 0) return end;
  const share = Math.min(covered / Math.hypot(from.x - end.x, from.y - end.y), 0.5);
  return { x: end.x + (from.x - end.x) * share, y: end.y + (from.y - end.y) * share };
}

/** The line drawn for a connector along `points`: ends with an arrowhead stop at the outer edge of a thick outline, which would cover the tip. */
export function drawnLine(points: Point[], ends: ConnectorEnds, from: BoxItem, to: BoxItem): Point[] {
  if (points.length < 2 || ends === "none") return points;
  const last = points.length - 1;
  const start = ends === "both" ? uncovered(from, points[0], points[1]) : points[0];
  const end = uncovered(to, points[last], points[last - 1]);
  return start === points[0] && end === points[last] ? points : [start, ...points.slice(1, last), end];
}

/** Path data of a connector's arrowheads: at the end, at both ends, or none. */
export function arrowHeads(points: Point[], ends: ConnectorEnds): string {
  if (ends === "none" || points.length < 2) return "";
  const end = `M${arrowHead(points[points.length - 2], points[points.length - 1])}Z`;
  return ends === "both" ? `${end}M${arrowHead(points[1], points[0])}Z` : end;
}

/** The arrowhead at `end`; on a last segment shorter than `ARROW_LENGTH` it shrinks to the segment, so it never overshoots the line. */
function arrowHead(start: Point, end: Point): string {
  const segment = Math.hypot(end.x - start.x, end.y - start.y);
  const length = segment || 1;
  const ux = (end.x - start.x) / length;
  const uy = (end.y - start.y) / length;
  const arrow = Math.min(ARROW_LENGTH, segment);
  const width = (ARROW_WIDTH * arrow) / ARROW_LENGTH;
  const baseX = end.x - ux * arrow;
  const baseY = end.y - uy * arrow;
  return [
    `${end.x} ${end.y}`,
    `${baseX - uy * width} ${baseY + ux * width}`,
    `${baseX + uy * width} ${baseY - ux * width}`,
  ].join("L");
}
