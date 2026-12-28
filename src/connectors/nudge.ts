import { intersects, type Box, type BoxItem, type ConnectorEnds, type Item, type Point } from "../board/model";
import { outerBox } from "../board/rotation";
import { boxOf } from "../board/ops";
import { BoxGrid } from "../board/boxGrid";
import { ARROW_LENGTH, blocksRoute, isObstacle, LANE_GAP, outlineEnd, TIGHT_PADDING } from "./route";

/** Segments closer than this count as running on top of each other; lanes half a `LANE_GAP` apart do not. */
const SHARED = LANE_GAP / 2 - 0.1;
/** Length along which two segments must run together to be separated. */
const MIN_OVERLAP = 4;
/** Distances tried between separated segments, widest first. */
const GAPS = [LANE_GAP, 12, 9, 6, 4];
/** Distance an end keeps from the corners of its item, at most a quarter of the side. */
const CORNER_ROOM = 12;
/** Length a segment next to a moved one keeps. */
const MIN_SEGMENT = 8;
/** Separated segments can meet others, which are then separated in turn, at most this often. */
const MAX_PASSES = 4;
const SAME = 0.01;

/** A connector to separate from others; `routed` ones stay clear of items, straight ones pass behind them anyway. */
export type NudgeLine = { id: string; points: Point[]; from: BoxItem; to: BoxItem; ends: ConnectorEnds; routed: boolean };

type Axis = "x" | "y";
/** Segment `index` of a line, at `at` on the axis it can move along, reaching from `start` to `end` on the other. */
type Segment = { line: number; index: number; across: Axis; at: number; start: number; end: number };

const along = (axis: Axis): Axis => (axis === "x" ? "y" : "x");
const overlap = (a: Segment, b: Segment): number => Math.min(a.end, b.end) - Math.max(a.start, b.start);
const cross = (a: Point, b: Point): number => Math.sign(a.x * b.y - a.y * b.x);

function segmentsOf(points: Point[], line: number): Segment[] {
  return points.slice(1).flatMap((q, index): Segment[] => {
    const p = points[index];
    const across: Axis | undefined = Math.abs(p.x - q.x) < SAME ? "x" : Math.abs(p.y - q.y) < SAME ? "y" : undefined;
    if (!across) return [];
    const [start, end] = [p[along(across)], q[along(across)]].sort((a, b) => a - b);
    return [{ line, index, across, at: p[across], start, end }];
  });
}

/** Groups of segments of different lines that run on top of each other, directly or through others. */
function clustersOf(segments: Segment[]): Segment[][] {
  const clusters: Segment[][] = [];
  for (const axis of ["x", "y"] as const) {
    const sorted = segments.filter((segment) => segment.across === axis).sort((a, b) => a.at - b.at || a.line - b.line || a.index - b.index);
    const parent = sorted.map((_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length && sorted[j].at - sorted[i].at < SHARED; j++) {
        if (sorted[i].line !== sorted[j].line && overlap(sorted[i], sorted[j]) > MIN_OVERLAP) parent[root(j)] = root(i);
      }
    }
    const groups = new Map<number, Segment[]>();
    sorted.forEach((segment, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), segment]));
    for (const group of groups.values()) if (group.length > 1) clusters.push(group);
  }
  return clusters;
}

/**
 * Follows lines `a` and `b` from their shared segments in direction `step` of `a` until they part. The side `a` then
 * turns to is the side it must run on so that they do not cross: 1 toward higher `across`, -1 lower, 0 either.
 */
function partingSide(a: Segment, b: Segment, lines: Point[][], step: 1 | -1): number {
  const [p, q] = [lines[a.line], lines[b.line]];
  const ahead = (points: Point[], index: number, by: number): Point => {
    const [from, to] = by > 0 ? [points[index], points[index + 1]] : [points[index + 1], points[index]];
    return { x: Math.sign(to.x - from.x), y: Math.sign(to.y - from.y) };
  };
  let heading = ahead(p, a.index, step);
  const ownHeading = ahead(q, b.index, 1);
  const stepB = ownHeading.x === heading.x && ownHeading.y === heading.y ? 1 : -1;
  const higher = cross(heading, a.across === "x" ? { x: 1, y: 0 } : { x: 0, y: 1 });
  let [i, j] = [a.index, b.index];
  for (;;) {
    const [cornerA, cornerB] = [p[step > 0 ? i + 1 : i], q[stepB > 0 ? j + 1 : j]];
    const lead = (cornerA.x - cornerB.x) * heading.x + (cornerA.y - cornerB.y) * heading.y;
    const [nextA, nextB] = [i + step, j + stepB];
    const turn = (points: Point[], next: number, by: number): number =>
      next < 0 || next > points.length - 2 ? 0 : cross(heading, ahead(points, next, by));
    const [turnA, turnB] = [turn(p, nextA, step), turn(q, nextB, stepB)];
    if (lead < -SAME) return turnA * higher;
    if (lead > SAME) return -turnB * higher;
    if (turnA === 0 || turnB === 0) return 0;
    if (turnA !== turnB) return turnA * higher;
    heading = ahead(p, nextA, step);
    [i, j] = [nextA, nextB];
  }
}

/** The lane of each segment, counted from the lowest `at`, so that lines cross as little as possible; only segments running together need different lanes. */
function lanesOf(cluster: Segment[], lines: Point[][]): number[] {
  const isBefore = cluster.map(() => new Set<number>());
  const together = (i: number, j: number): boolean => cluster[i].line !== cluster[j].line && overlap(cluster[i], cluster[j]) > MIN_OVERLAP;
  for (let i = 0; i < cluster.length; i++) {
    for (let j = i + 1; j < cluster.length; j++) {
      if (!together(i, j)) continue;
      const [first, second] = cluster[i].line < cluster[j].line ? [i, j] : [j, i];
      const [a, b] = [cluster[first], cluster[second]];
      const apart = Math.abs(a.at - b.at) > SAME ? Math.sign(a.at - b.at) : 0;
      const side = apart || partingSide(a, b, lines, 1) || partingSide(a, b, lines, -1) || -1;
      if (side < 0) isBefore[second].add(first);
      else isBefore[first].add(second);
    }
  }
  const lanes = cluster.map(() => -1);
  const waiting = new Set(cluster.keys());
  while (waiting.size > 0) {
    const open = (i: number): number => [...isBefore[i]].filter((j) => waiting.has(j)).length;
    const next = [...waiting].reduce((best, i) => (open(i) < open(best) ? i : best));
    waiting.delete(next);
    lanes[next] = Math.max(-1, ...cluster.map((_, j) => (lanes[j] >= 0 && together(next, j) ? lanes[j] : -1))) + 1;
  }
  return lanes;
}

/** How far `segment` can move either way: along the side of its item, clear of `obstacles`, without squashing its neighbours. */
function roomFor({ index, across, at, start, end }: Segment, points: Point[], { from, to, ends }: NudgeLine, obstacles: Box[]): [number, number] {
  let [low, high] = [-Infinity, Infinity];
  const last = points.length - 2;
  const size = across === "x" ? "w" : "h";
  const alongAxis = along(across);
  const length = across === "x" ? "h" : "w";
  for (const item of [...(index === 0 ? [from] : []), ...(index === last ? [to] : [])].map(outerBox)) {
    const margin = Math.min(CORNER_ROOM, item[size] / 4);
    low = Math.max(low, item[across] + margin);
    high = Math.min(high, item[across] + item[size] - margin);
  }
  for (const box of obstacles) {
    if (box[alongAxis] - TIGHT_PADDING >= end || box[alongAxis] + box[length] + TIGHT_PADDING <= start) continue;
    if (box[across] + box[size] <= at) low = Math.max(low, box[across] + box[size] + TIGHT_PADDING);
    else if (box[across] >= at) high = Math.min(high, box[across] - TIGHT_PADDING);
  }
  const neighbour = (far: Point | undefined, hasArrow: boolean): void => {
    if (!far) return;
    const reach = at - far[across];
    const kept = Math.min(Math.abs(reach), hasArrow ? ARROW_LENGTH + MIN_SEGMENT : MIN_SEGMENT);
    if (reach > 0) low = Math.max(low, far[across] + kept);
    else high = Math.min(high, far[across] - kept);
  };
  neighbour(points[index - 1], index === 1 && ends === "both");
  neighbour(points[index + 2], index === last - 1 && ends !== "none");
  return [Math.min(low, at), Math.max(high, at)];
}

/** New positions for the segments of `cluster`: in lanes around their middle, as far apart as their `rooms` allow. */
function spread(cluster: Segment[], lanes: number[], rooms: [number, number][]): number[] | undefined {
  const ats = cluster.map(({ at }) => at);
  const middle = (Math.min(...ats) + Math.max(...ats)) / 2;
  const highest = Math.max(...lanes);
  for (const gap of GAPS) {
    const low = Math.max(...rooms.map(([from], i) => from - lanes[i] * gap));
    const high = Math.min(...rooms.map(([, to], i) => to - lanes[i] * gap));
    if (low > high) continue;
    const first = Math.min(high, Math.max(low, middle - (highest * gap) / 2));
    return lanes.map((lane) => first + lane * gap);
  }
  return undefined;
}

/** The obstacles in or near an area, by their `outerBox`. */
type Near = (area: Box) => Iterable<Box & { item: BoxItem }>;

const byId = (a: { id: string }, b: { id: string }): number => (a.id < b.id ? -1 : 1);

/**
 * A line after separating it. The rest says what the result depends on: `passes` holds its segments at the start of each pass,
 * `strips` the areas searched for obstacles, `area` where another line could share a stretch with it, and lines of the same `group` shared a stretch, directly or through others.
 */
type Separated = { line: NudgeLine; points: Point[]; passes: Segment[][]; strips: Box[]; area: Box; group: number };

/** The box around `segments`, with room for others close enough to run together with them. */
function areaOf(segments: Segment[]): Box {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { across, at, start, end } of segments) {
    const [x0, x1, y0, y1] = across === "x" ? [at, at, start, end] : [start, end, at, at];
    [left, top, right, bottom] = [Math.min(left, x0), Math.min(top, y0), Math.max(right, x1), Math.max(bottom, y1)];
  }
  return { x: left - SHARED, y: top - SHARED, w: right - left + 2 * SHARED, h: bottom - top + 2 * SHARED };
}

/** Separates `sorted`, lines in order of their ids, from each other. */
function separate(sorted: NudgeLine[], near: Near): Separated[] {
  const points = sorted.map((line) => line.points);
  const passes = sorted.map((): Segment[][] => []);
  const strips = sorted.map((): Box[] => []);
  const parent = sorted.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const moved = new Set<number>();
  /** What `segment` must stay clear of when it moves by up to `reach`. */
  const obstaclesOf = ({ line, across, at, start, end }: Segment, reach: number): Box[] => {
    const { from, to, routed } = sorted[line];
    if (!routed) return [];
    const [a, b] = [start - TIGHT_PADDING, end - start + 2 * TIGHT_PADDING];
    const strip = across === "x" ? { x: at - reach, y: a, w: 2 * reach, h: b } : { x: a, y: at - reach, w: b, h: 2 * reach };
    strips[line].push(strip);
    return [...[...near(strip)].filter(({ item }) => blocksRoute(item, from, to)), outerBox(from), outerBox(to)];
  };
  let dirty = new Set(sorted.keys());
  for (let pass = 0; pass < MAX_PASSES && dirty.size > 0; pass++) {
    passes.forEach((own, line) => own.push(dirty.has(line) ? segmentsOf(points[line], line) : own[pass - 1]));
    dirty = new Set();
    for (const cluster of clustersOf(passes.flatMap((own) => own[pass]))) {
      for (const { line } of cluster) parent[root(line)] = root(cluster[0].line);
      const current = cluster.map((segment) => ({ ...segment, at: points[segment.line][segment.index][segment.across] }));
      const reach = 2 * LANE_GAP * current.length;
      const rooms = current.map((segment) => roomFor(segment, points[segment.line], sorted[segment.line], obstaclesOf(segment, reach)));
      const targets = spread(current, lanesOf(current, points), rooms);
      if (!targets) continue;
      current.forEach(({ line, index, across, at }, i) => {
        if (Math.abs(targets[i] - at) < SAME) return;
        points[line] = points[line].map((p, k) => (k === index || k === index + 1 ? { ...p, [across]: targets[i] } : p));
        moved.add(line);
        dirty.add(line);
      });
    }
  }
  for (const line of moved) {
    const path = points[line];
    const last = path.length - 1;
    const { from, to, points: before } = sorted[line];
    const isMoved = (k: number): boolean => Math.hypot(path[k].x - before[k].x, path[k].y - before[k].y) > SAME;
    const [start, end] = [isMoved(0) ? outlineEnd(from, path[0], path[1]) : path[0], isMoved(last) ? outlineEnd(to, path[last], path[last - 1]) : path[last]];
    points[line] = path.map((p, k) => (k === 0 ? start : k === last ? end : p));
  }
  return sorted.map((line, i) => ({ line, points: points[i], passes: passes[i], strips: strips[i], area: areaOf(passes[i].flat()), group: root(i) }));
}

const runTogether = (a: Segment, b: Segment): boolean => a.across === b.across && Math.abs(a.at - b.at) < SHARED && overlap(a, b) > MIN_OVERLAP;

/** Whether two lines separated apart from each other share a stretch at the start of any pass, so that they belong together. */
function meet({ passes: a, area }: Separated, { passes: b, area: other }: Separated): boolean {
  if (!intersects(area, other)) return false;
  for (let pass = 0; pass < Math.max(a.length, b.length); pass++) {
    const [own, others] = [a[Math.min(pass, a.length - 1)], b[Math.min(pass, b.length - 1)]];
    if (own.some((segment) => others.some((near) => runTogether(segment, near)))) return true;
  }
  return false;
}

const sameLine = (a: NudgeLine, b: NudgeLine): boolean =>
  a === b || (a.points === b.points && a.from === b.from && a.to === b.to && a.ends === b.ends && a.routed === b.routed);

/** Above this share of lines to separate again, all of them are: looking for others they meet would take longer. */
const MOST = 0.25;

/**
 * Separates connectors that run on top of each other and remembers the result, so that after a change only the groups
 * of lines it reaches are separated again. The result is always that of `nudgeLines`.
 */
export class NudgedLines {
  private separated = new Map<string, Separated>();

  /**
   * The points of `lines` after separating them, in the same order. `changed` are the old and new boxes of the items
   * that differ from those of the last update.
   */
  update(lines: NudgeLine[], items: Item[], changed: Box[]): Point[][] {
    const sorted = [...lines].sort(byId);
    const before = this.separated;
    const present = new Set(sorted.map(({ id }) => id));
    const groups = new Set<number>();
    for (const [id, { strips, group }] of before) {
      if (!present.has(id) || strips.some((strip) => changed.some((box) => intersects(strip, box)))) groups.add(group);
    }
    for (const line of sorted) {
      const known = before.get(line.id);
      if (known && !sameLine(known.line, line)) groups.add(known.group);
    }
    let grid: BoxGrid<Box & { item: BoxItem }> | undefined;
    const near: Near = (area) => (grid ??= new BoxGrid(items.filter(isObstacle).map((item) => ({ ...boxOf(outerBox(item)), item })))).near(area);
    for (;;) {
      const isKept = ({ id }: NudgeLine): boolean => before.has(id) && !groups.has(before.get(id)!.group);
      const again = sorted.filter((line) => !isKept(line));
      const all = again.length > sorted.length * MOST;
      const fresh = separate(all ? sorted : again, near);
      const kept = all ? [] : sorted.filter(isKept).map(({ id }) => before.get(id)!);
      const met = kept.filter((line) => fresh.some((other) => meet(line, other)));
      if (met.length > 0) {
        for (const { group } of met) groups.add(group);
        continue;
      }
      const offset = Math.max(-1, ...kept.map(({ group }) => group)) + 1;
      this.separated = new Map([...kept, ...fresh.map((line) => ({ ...line, group: line.group + offset }))].map((line) => [line.line.id, line]));
      return lines.map(({ id }) => this.separated.get(id)!.points);
    }
  }
}

/**
 * The points of `lines` after separating connectors that run on top of each other: shared stretches move sideways
 * into lanes, ordered by where each line turns off. A line that stays keeps its `points` array. Depends only on the
 * lines and items, not on the order of `lines`.
 */
export const nudgeLines = (lines: NudgeLine[], items: Item[]): Point[][] => new NudgedLines().update(lines, items, []);
