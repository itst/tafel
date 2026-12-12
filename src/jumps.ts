import { boundsOf, type Box, type ConnectorEnds, type Point } from "./model";
import { ARROW_LENGTH, cornerRadius } from "./route";

/** Radius of the arc a connector makes over one it crosses. */
export const JUMP_RADIUS = 6;
/** Sine of the flattest angle at which lines get a jump; at flatter ones an arc would not clear the other line. */
const MIN_SINE = 0.35;
/** A crossing this close to the end of a segment is a line touching or joining another, not crossing it. */
const TOUCH = 1;

/** The line of a connector, as far as jumps depend on it; `rounded` lines need room for their corners. */
export type Line = { points: Point[]; rounded: boolean; ends: ConnectorEnds };

/** A jump on segment `segment` (from `points[segment]` to the next point), between two distances from its start. */
export type Jump = { segment: number; from: number; to: number };

/** Where segments `p`–`p2` and `q`–`q2` cross, as distances from their starts; undefined if they only touch or cross too flatly. */
function crossing(p: Point, p2: Point, q: Point, q2: Point): [number, number] | undefined {
  const [rx, ry, sx, sy] = [p2.x - p.x, p2.y - p.y, q2.x - q.x, q2.y - q.y];
  const [r, s] = [Math.hypot(rx, ry), Math.hypot(sx, sy)];
  const cross = rx * sy - ry * sx;
  if (Math.abs(cross) <= MIN_SINE * r * s) return undefined;
  const a = (((q.x - p.x) * sy - (q.y - p.y) * sx) / cross) * r;
  const b = (((q.x - p.x) * ry - (q.y - p.y) * rx) / cross) * s;
  return a > TOUCH && a < r - TOUCH && b > TOUCH && b < s - TOUCH ? [a, b] : undefined;
}

/** The jump of `line` at distance `at` along a segment, unless it would run into a rounded corner, an arrowhead or an end. */
function jumpAt({ points, rounded, ends }: Line, segment: number, at: number): Jump | undefined {
  const [p, q] = [points[segment], points[segment + 1]];
  const last = points.length - 2;
  const before = segment > 0 ? (rounded ? cornerRadius(points, segment) : 0) : ends === "both" ? ARROW_LENGTH : 0;
  const after = segment < last ? (rounded ? cornerRadius(points, segment + 1) : 0) : ends === "none" ? 0 : ARROW_LENGTH;
  const [from, to] = [at - JUMP_RADIUS, at + JUMP_RADIUS];
  return from >= before && to <= Math.hypot(q.x - p.x, q.y - p.y) - after ? { segment, from, to } : undefined;
}

/** Sorted along the line, with jumps that touch or nearly do joined into one. */
function joined(jumps: Jump[]): Jump[] {
  const result: Jump[] = [];
  for (const jump of jumps.sort((a, b) => a.segment - b.segment || a.from - b.from)) {
    const last = result[result.length - 1];
    if (last?.segment === jump.segment && jump.from - last.to < JUMP_RADIUS) last.to = Math.max(last.to, jump.to);
    else result.push(jump);
  }
  return result;
}

/**
 * The jumps of each of `lines`, given in z-order. Where two lines cross, the upper one jumps, or the lower one where
 * the upper has no room for it; if neither has, they just cross.
 */
export function lineJumps(lines: Line[]): Jump[][] {
  const jumps: Jump[][] = lines.map(() => []);
  const boxes = lines
    .map(({ points }, index) => ({ index, box: boundsOf(points.map((p) => ({ ...p, w: 0, h: 0 }))) }))
    .filter((entry): entry is { index: number; box: Box } => entry.box !== undefined)
    .sort((a, b) => a.box.x - b.box.x);
  boxes.forEach(({ index, box }, i) => {
    for (let j = i + 1; j < boxes.length && boxes[j].box.x <= box.x + box.w; j++) {
      const other = boxes[j];
      if (other.box.y > box.y + box.h || box.y > other.box.y + other.box.h) continue;
      const [low, high] = index < other.index ? [index, other.index] : [other.index, index];
      const [lower, upper] = [lines[low], lines[high]];
      for (let m = 0; m < upper.points.length - 1; m++) {
        for (let n = 0; n < lower.points.length - 1; n++) {
          const at = crossing(upper.points[m], upper.points[m + 1], lower.points[n], lower.points[n + 1]);
          if (!at) continue;
          const jump = jumpAt(upper, m, at[0]);
          if (jump) {
            jumps[high].push(jump);
            continue;
          }
          const instead = jumpAt(lower, n, at[1]);
          if (instead) jumps[low].push(instead);
        }
      }
    }
  });
  return jumps.map(joined);
}
