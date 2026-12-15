import {
  center,
  connectorEndpoints,
  containsBox,
  intersects,
  isBoxItem,
  type Box,
  type BoxItem,
  type ConnectorEnds,
  type ConnectorItem,
  type ConnectorRoute,
  type Item,
  type Placed,
  type Point,
} from "./model";
import { JUMP_RADIUS, type Jump } from "./jumps";
import { outerBox, rotatePoint } from "./rotation";
import { type ConnectorOutline, insidePolygon, polygonExit, shapeGeometry } from "./shapes";

export const ROUTE_PADDING = 16;
export const ROUTE_STUB = 16;
export const ROUTE_MARGIN = 200;
export const BEND_PENALTY = 40;
export const CORNER_RADIUS = 12;
export const ARROW_LENGTH = 14;
/** Straight run a route ends with after its last bend, so the arrowhead never sits on the rounded corner. */
export const ARROW_ROOM = ARROW_LENGTH + CORNER_RADIUS;
export const TIGHT_PADDING = 4;
export const MAX_GRID_NODES = 100_000;
/** Distance between neighbouring connectors that join the same two items, and between nested self-loops. */
export const LANE_GAP = 16;
/** How far a self-loop reaches beyond its item; more than `ARROW_ROOM`, so the arrowhead sits on a straight run. */
export const SELF_LOOP_REACH = 32;
/** Distance a label moved clear of an item keeps from items, where there is room. */
export const LABEL_GAP = 4;

const OBSTACLE_KINDS = new Set<Item["kind"]>(["sticky", "text", "shape", "image", "icon"]);

type Direction = 0 | 1 | 2 | 3;
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const opposite = (d: number): number => (d + 2) % 4;

type Port = { point: Point; stub: Point; dir: Direction };

/** Ports in fixed order: top, right, bottom, left; each with a stub `ROUTE_STUB` outwards. */
function portsOf(box: Box, stub = ROUTE_STUB): Port[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const points: Point[] = [
    { x: cx, y: box.y },
    { x: box.x + box.w, y: cy },
    { x: cx, y: box.y + box.h },
    { x: box.x, y: cy },
  ];
  return points.map((point, dir) => ({
    point,
    stub: { x: point.x + DX[dir] * stub, y: point.y + DY[dir] * stub },
    dir: dir as Direction,
  }));
}

/** The box around `placed`, grown by `p` on every side. */
function padded(placed: Placed, p: number): Box {
  const box = outerBox(placed);
  return { x: box.x - p, y: box.y - p, w: box.w + 2 * p, h: box.h + 2 * p };
}

const unionOf = (boxes: Box[]): Box => {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, w: Math.max(...boxes.map((box) => box.x + box.w)) - x, h: Math.max(...boxes.map((box) => box.y + box.h)) - y };
};

/** Items a route between `from` and `to` must avoid: notes, text, shapes and images other than the endpoints and anything containing them. */
export function routeObstacles(items: Item[], from: BoxItem, to: BoxItem): BoxItem[] {
  return items.filter((item): item is BoxItem => isObstacle(item) && blocksRoute(item, from, to));
}

/** Whether routes avoid `item` at all: notes, text, shapes, images and icons. */
export const isObstacle = (item: Item): item is BoxItem => isBoxItem(item) && OBSTACLE_KINDS.has(item.kind);

/** Whether a route between `from` and `to` must avoid the obstacle `item`: not one of them and not containing one. */
export const blocksRoute = (item: BoxItem, from: BoxItem, to: BoxItem): boolean =>
  item.id !== from.id && item.id !== to.id && !containsBox(item, from) && !containsBox(item, to);

/** Both endpoints' bounding box, expanded by `ROUTE_MARGIN`. */
export function searchArea(from: Box, to: Box): Box {
  return padded(unionOf([from, to]), ROUTE_MARGIN);
}

/** Sorted unique values inside [min, max]. */
function candidates(values: number[], min: number, max: number): number[] {
  return [...new Set(values.filter((v) => v >= min && v <= max))].sort((a, b) => a - b);
}

/** First index whose value is strictly greater than `v`. */
function upperBound(values: number[], v: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] <= v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

type Found = { points: Point[]; cost: number; bends: number; length: number };

/** Binary min-heap of integer values ordered by a numeric key; the pop order is deterministic. */
class Heap {
  private keys = new Float64Array(1024);
  private values = new Int32Array(1024);
  size = 0;
  push(key: number, value: number): void {
    if (this.size === this.keys.length) {
      const keys = new Float64Array(this.size * 2);
      keys.set(this.keys);
      this.keys = keys;
      const values = new Int32Array(this.size * 2);
      values.set(this.values);
      this.values = values;
    }
    const { keys, values } = this;
    let i = this.size++;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent];
      values[i] = values[parent];
      i = parent;
    }
    keys[i] = key;
    values[i] = value;
  }
  topKey(): number {
    return this.keys[0];
  }
  pop(): number {
    const { keys, values } = this;
    const top = values[0];
    const n = --this.size;
    const key = keys[n];
    const value = values[n];
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      if (l >= n) break;
      const c = l + 1 < n && keys[l + 1] < keys[l] ? l + 1 : l;
      if (keys[c] >= key) break;
      keys[i] = keys[c];
      values[i] = values[c];
      i = c;
    }
    keys[i] = key;
    values[i] = value;
    return top;
  }
}

const BEND_TIE = 1e-3;
const MIDLINE_BONUS = 1e-4;
const DEPTH_TIE = 1e-9;

/** One bend-penalised search from every `from` port to any `to` port over the sparse grid of padded obstacle edges and centre lines, port stubs and the midlines between the endpoints; gives up on grids over `MAX_GRID_NODES`. */
function search(from: Box, to: Box, obstacles: Box[], area: Box, padding: number, endStub: number, startStub = ROUTE_STUB): Found | undefined {
  const blockers = [from, to, ...obstacles].map((box) => padded(box, padding));
  const fromPorts = portsOf(from, startStub);
  const toPorts = portsOf(to, endStub);
  const stubs = [...fromPorts, ...toPorts].map((port) => port.stub);
  const midX = [(from.x + from.w + to.x) / 2, (to.x + to.w + from.x) / 2];
  const midY = [(from.y + from.h + to.y) / 2, (to.y + to.h + from.y) / 2];
  const xs = candidates(
    [area.x, area.x + area.w, ...blockers.flatMap((box) => [box.x, box.x + box.w / 2, box.x + box.w]), ...stubs.map((p) => p.x), ...midX],
    area.x,
    area.x + area.w,
  );
  const ys = candidates(
    [area.y, area.y + area.h, ...blockers.flatMap((box) => [box.y, box.y + box.h / 2, box.y + box.h]), ...stubs.map((p) => p.y), ...midY],
    area.y,
    area.y + area.h,
  );
  const nx = xs.length;
  const ny = ys.length;
  if (nx * ny > MAX_GRID_NODES) return undefined;
  const onMidX = xs.map((x) => midX.includes(x));
  const onMidY = ys.map((y) => midY.includes(y));
  const blocked = new Uint8Array(nx * ny);
  for (const box of blockers) {
    const i0 = upperBound(xs, box.x);
    const j0 = upperBound(ys, box.y);
    for (let j = j0; j < ny && ys[j] < box.y + box.h; j++) {
      for (let i = i0; i < nx && xs[i] < box.x + box.w; i++) blocked[j * nx + i] = 1;
    }
  }
  const xIndex = new Map(xs.map((x, i) => [x, i]));
  const yIndex = new Map(ys.map((y, j) => [y, j]));
  const nodeOf = (p: Point): number => {
    const i = xIndex.get(p.x);
    const j = yIndex.get(p.y);
    return i === undefined || j === undefined || blocked[j * nx + i] ? -1 : j * nx + i;
  };

  const targets = new Map<number, number[]>();
  toPorts.forEach((port, k) => {
    const node = nodeOf(port.stub);
    if (node >= 0) targets.set(node, [...(targets.get(node) ?? []), k]);
  });
  const starts = fromPorts.flatMap((port, k) => {
    const node = nodeOf(port.stub);
    return node < 0 ? [] : [{ node, port, k }];
  });
  if (targets.size === 0 || starts.length === 0) return undefined;
  const targetNodes = [...targets.keys()];
  const heuristic = (node: number): number => {
    const x = xs[node % nx];
    const y = ys[Math.floor(node / nx)];
    let best = Infinity;
    for (const t of targetNodes) best = Math.min(best, Math.abs(xs[t % nx] - x) + Math.abs(ys[Math.floor(t / nx)] - y));
    return best;
  };

  const states = nx * ny * 4;
  const cost = new Float64Array(states).fill(Infinity);
  const bendsOf = new Int32Array(states);
  const previous = new Int32Array(states).fill(-1);
  const startPort = new Int8Array(states).fill(-1);
  const heap = new Heap();
  starts.forEach(({ node, port, k }) => {
    const state = node * 4 + port.dir;
    if (cost[state] <= 0) return;
    cost[state] = 0;
    startPort[state] = k;
    heap.push(heuristic(node) + k * DEPTH_TIE, state);
  });

  let best: { key: number[]; state: number; toPort: number } | undefined;
  while (heap.size > 0) {
    if (best && heap.topKey() > best.key[0] + (best.key[1] + 0.5) * BEND_TIE) break;
    const state = heap.pop();
    const g = cost[state];
    const bends = bendsOf[state];
    const node = state >> 2;
    const dir = state & 3;
    const targetPorts = targets.get(node);
    if (targetPorts) {
      for (const k of targetPorts) {
        if (dir === toPorts[k].dir) continue;
        const turn = dir === opposite(toPorts[k].dir) ? 0 : BEND_PENALTY;
        const key = [g + turn, bends + (turn ? 1 : 0), g, k];
        if (!best || compare(key, best.key) < 0) best = { key, state, toPort: k };
      }
    }
    const i = node % nx;
    const j = (node - i) / nx;
    for (let d = 0; d < 4; d++) {
      if (d === opposite(dir)) continue;
      const ni = i + DX[d];
      const nj = j + DY[d];
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      const next = nj * nx + ni;
      if (blocked[next]) continue;
      const turn = d === dir ? 0 : 1;
      const midline = turn === 1 && (d % 2 === 0 ? onMidX[i] : onMidY[j]);
      const ng = g + Math.abs(xs[ni] - xs[i]) + Math.abs(ys[nj] - ys[j]) + turn * BEND_PENALTY - (midline ? MIDLINE_BONUS : 0);
      const nb = bends + turn;
      const nextState = next * 4 + d;
      if (ng > cost[nextState] || (ng === cost[nextState] && nb >= bendsOf[nextState])) continue;
      cost[nextState] = ng;
      bendsOf[nextState] = nb;
      previous[nextState] = state;
      heap.push(ng + heuristic(next) + nb * BEND_TIE - ng * DEPTH_TIE, nextState);
    }
  }
  if (!best) return undefined;

  const nodes: Point[] = [];
  let state = best.state;
  let first = state;
  while (state >= 0) {
    const node = state >> 2;
    nodes.push({ x: xs[node % nx], y: ys[Math.floor(node / nx)] });
    first = state;
    state = previous[state];
  }
  nodes.reverse();
  const fromPort = fromPorts[startPort[first]];
  const toPort = toPorts[best.toPort];
  return {
    points: simplify([fromPort.point, ...nodes, toPort.point]),
    cost: best.key[0],
    bends: best.key[1],
    length: best.key[2],
  };
}

function compare(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Drops repeated points and points in the middle of a straight run. */
function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    const before = out[out.length - 2];
    if (before && last && ((before.x === last.x && last.x === p.x) || (before.y === last.y && last.y === p.y))) out.pop();
    out.push(p);
  }
  return out;
}

/** Obstacle-ignoring Z or L path between the facing sides of the two boxes. */
function fallback(from: Box, to: Box): Point[] {
  const dx = to.x + to.w / 2 - (from.x + from.w / 2);
  const dy = to.y + to.h / 2 - (from.y + from.h / 2);
  const [a, b] = [portsOf(from), portsOf(to)];
  if (Math.abs(dx) >= Math.abs(dy)) {
    const p = dx >= 0 ? a[1].point : a[3].point;
    const q = dx >= 0 ? b[3].point : b[1].point;
    const mx = (p.x + q.x) / 2;
    return simplify([p, { x: mx, y: p.y }, { x: mx, y: q.y }, q]);
  }
  const p = dy >= 0 ? a[2].point : a[0].point;
  const q = dy >= 0 ? b[0].point : b[2].point;
  const my = (p.y + q.y) / 2;
  return simplify([p, { x: p.x, y: my }, { x: q.x, y: my }, q]);
}

/** Straight line from the inner box's side nearest to the outer box's border, for a connector between an item and its container. */
function nestedPath(inner: Box, outer: Box): Point[] {
  const gaps = [inner.y - outer.y, outer.x + outer.w - inner.x - inner.w, outer.y + outer.h - inner.y - inner.h, inner.x - outer.x];
  const side = gaps.indexOf(Math.min(...gaps));
  const start = portsOf(inner)[side].point;
  const end = side % 2 === 0 ? { x: start.x, y: side === 0 ? outer.y : outer.y + outer.h } : { x: side === 1 ? outer.x + outer.w : outer.x, y: start.y };
  return [start, end];
}

/** Searches with `ARROW_ROOM` before the target (and after the source when it has an arrowhead too), then with the shorter `ROUTE_STUB` where that does not fit. */
function searchWithRoom(from: Box, to: Box, obstacles: Box[], area: Box, roomAtStart: boolean): Found | undefined {
  return (
    search(from, to, obstacles, area, ROUTE_PADDING, ARROW_ROOM, roomAtStart ? ARROW_ROOM : ROUTE_STUB) ??
    search(from, to, obstacles, area, ROUTE_PADDING, ROUTE_STUB)
  );
}

export type Route = {
  points: Point[];
  /** Any box item added, removed or changed within `ROUTE_PADDING` of this box may change the route. */
  area: Box;
  /** No route clear of the obstacles exists: `points` take the shortest way across them. */
  blocked?: true;
};

/** Orthogonal route from the border of the box around `start` to that around `end` that keeps `ROUTE_PADDING` (in tight spots `TIGHT_PADDING`) clear of the boxes around `inTheWay`; cost is length plus `BEND_PENALTY` per bend. */
export function routeConnector(start: Placed, end: Placed, inTheWay: Placed[], roomAtStart = false): Route {
  const [from, to] = [outerBox(start), outerBox(end)];
  const obstacles = inTheWay.map(outerBox);
  const area = searchArea(from, to);
  if (containsBox(to, from)) return { points: nestedPath(from, to), area };
  if (containsBox(from, to)) return { points: nestedPath(to, from).reverse(), area };
  const near = obstacles.filter((box) => intersects(padded(box, ROUTE_PADDING), area));
  const found = searchWithRoom(from, to, near, area, roomAtStart) ?? search(from, to, near, area, TIGHT_PADDING, ROUTE_STUB);
  if (found) return { points: found.points, area };
  const wide = padded(unionOf([from, to, ...obstacles]), ROUTE_MARGIN);
  const retry =
    (near.length < obstacles.length ? searchWithRoom(from, to, obstacles, wide, roomAtStart) : undefined) ??
    searchPastCovering(from, to, obstacles, wide, roomAtStart);
  return retry ? { points: retry.points, area: wide } : { points: fallback(from, to), area: wide, blocked: true };
}

/** Searches again with the boxes that cover `from` or `to` treated as passable: they can block every port of an endpoint. */
function searchPastCovering(from: Box, to: Box, obstacles: Box[], area: Box, roomAtStart: boolean): Found | undefined {
  const free = obstacles.filter((box) => !intersects(box, padded(from, ROUTE_PADDING)) && !intersects(box, padded(to, ROUTE_PADDING)));
  return free.length < obstacles.length ? searchWithRoom(from, to, free, area, roomAtStart) : undefined;
}

export function routeOrthogonal(from: Box, to: Box, obstacles: Box[]): Point[] {
  return routeConnector(from, to, obstacles).points;
}

export function connectorPoints(route: ConnectorRoute, from: Box, to: Box, obstacles: Box[]): Point[] {
  return route === "straight" ? connectorEndpoints(from, to) : routeOrthogonal(from, to, obstacles);
}

const num = (v: number): string => String(Math.round(v * 100) / 100);
const pt = (p: Point): string => `${num(p.x)} ${num(p.y)}`;

/** Radius of the curve that replaces corner `index` of a rounded route: up to `CORNER_RADIUS`, at most half of either adjacent segment. */
export function cornerRadius(points: Point[], index: number): number {
  const [before, corner, after] = [points[index - 1], points[index], points[index + 1]];
  return Math.min(CORNER_RADIUS, Math.hypot(corner.x - before.x, corner.y - before.y) / 2, Math.hypot(after.x - corner.x, after.y - corner.y) / 2);
}

/**
 * The path of `jump` on the segment from `p` to `q`: a quarter circle out, a flat top if it spans several crossings,
 * and a quarter circle back. It bulges upwards, or to the right on a vertical line, whichever way the line runs.
 */
function jumpData(p: Point, q: Point, { from, to }: Jump): string {
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  const [ux, uy] = [(q.x - p.x) / length, (q.y - p.y) / length];
  const left = ux > 1e-6 || (Math.abs(ux) <= 1e-6 && uy > 0);
  const [nx, ny] = left ? [uy, -ux] : [-uy, ux];
  const r = JUMP_RADIUS;
  const at = (along: number, out: number): string => pt({ x: p.x + ux * along + nx * out, y: p.y + uy * along + ny * out });
  const arc = `A${r} ${r} 0 0 ${left ? 1 : 0} `;
  const top = to - from > 2 * r + 1e-6 ? `L${at(to - r, r)}` : "";
  return `L${at(from, 0)}${arc}${at(from + r, r)}${top}${arc}${at(to, 0)}`;
}

/** SVG path data with `jumps` over other connectors, sorted along the line; rounded routes get curves for corners (see `cornerRadius`). */
export function pathData(points: Point[], route: ConnectorRoute, jumps: Jump[] = []): string {
  if (points.length === 0) return "";
  let d = `M${pt(points[0])}`;
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const prev = points[i - 1];
    const next = points[i + 1];
    for (const jump of jumps) if (jump.segment === i - 1) d += jumpData(prev, p, jump);
    const r = route === "rounded" && next ? cornerRadius(points, i) : 0;
    if (r <= 0) {
      d += `L${pt(p)}`;
      continue;
    }
    const lenIn = Math.hypot(p.x - prev.x, p.y - prev.y);
    const lenOut = Math.hypot(next.x - p.x, next.y - p.y);
    const start = { x: p.x - ((p.x - prev.x) / lenIn) * r, y: p.y - ((p.y - prev.y) / lenIn) * r };
    const end = { x: p.x + ((next.x - p.x) / lenOut) * r, y: p.y + ((next.y - p.y) / lenOut) * r };
    d += `L${pt(start)}Q${pt(p)} ${pt(end)}`;
  }
  return d;
}

export function pointAtHalfLength(points: Point[]): Point {
  return pointAtFraction(points, 0.5);
}

/** The point at `fraction` (0 = start, 1 = end) of the polyline's length. */
export function pointAtFraction(points: Point[], fraction: number): Point {
  const lengths = points.slice(1).map((q, i) => Math.hypot(q.x - points[i].x, q.y - points[i].y));
  let remaining = lengths.reduce((sum, len) => sum + len, 0) * fraction;
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i]) {
      const t = lengths[i] === 0 ? 0 : remaining / lengths[i];
      const p = points[i];
      const q = points[i + 1];
      return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
    }
    remaining -= lengths[i];
  }
  return points[points.length - 1] ?? { x: 0, y: 0 };
}

/** How far along the polyline `points`, as a fraction of its length, its point nearest to `target` is. */
export function nearestFraction(points: Point[], target: Point): number {
  let best = { distance: Infinity, at: 0 };
  let before = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const [dx, dy] = [points[i].x - p.x, points[i].y - p.y];
    const length = Math.hypot(dx, dy);
    if (length === 0) continue;
    const t = Math.min(1, Math.max(0, ((target.x - p.x) * dx + (target.y - p.y) * dy) / length ** 2));
    const distance = Math.hypot(p.x + dx * t - target.x, p.y + dy * t - target.y);
    if (distance < best.distance) best = { distance, at: before + t * length };
    before += length;
  }
  return before === 0 ? 0 : Math.min(1, best.at / before);
}

/**
 * Where a connector runs among those joining the same items: `offset` px to the left of its direction, label at `at`
 * of its length (spread evenly, so tall labels of short parallel connectors stay apart), `loop` the nesting of a
 * self-loop, `spread` how far the outermost lane of its group runs from their shared route (0 when no other
 * connector joins the same two items).
 */
export type Lane = { offset: number; at: number; loop: number; spread: number };
export const NO_LANE: Lane = { offset: 0, at: 0.5, loop: 0, spread: 0 };

/**
 * Lanes of connectors that share both items with another connector (in either direction), and of self-loops, in
 * z-order; every other connector is on `NO_LANE`. Offsets and label positions are mirrored for connectors running
 * the other way, so `A→B` and `B→A` separate.
 */
export function connectorLanes(items: Item[]): Map<string, Lane> {
  const groups = new Map<string, ConnectorItem[]>();
  for (const item of items) {
    if (item.kind !== "connector") continue;
    const key = item.from < item.to ? `${item.from}\n${item.to}` : `${item.to}\n${item.from}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  const lanes = new Map<string, Lane>();
  for (const group of groups.values()) {
    group.forEach((item, k) => {
      if (item.from === item.to) {
        if (k > 0 || group.length > 1) lanes.set(item.id, { ...NO_LANE, loop: k });
        return;
      }
      if (group.length === 1) return;
      const forward = item.from < item.to;
      const spread = ((group.length - 1) / 2) * LANE_GAP;
      const offset = k * LANE_GAP - spread;
      const at = (k + 0.5) / group.length;
      lanes.set(item.id, { offset: forward ? offset : -offset, at: forward ? at : 1 - at, loop: 0, spread });
    });
  }
  return lanes;
}

/** An orthogonal loop out of the top of the box around `placed`, over its top-right corner and back into its right side; loop `index` n encloses loops 0…n−1. */
export function selfLoop(placed: Placed, index = 0): Point[] {
  const box = outerBox(placed);
  const reach = SELF_LOOP_REACH + index * LANE_GAP;
  const inset = Math.min(box.w / 4 + index * LANE_GAP, box.w);
  const drop = Math.min(box.h / 4 + index * LANE_GAP, box.h);
  const right = box.x + box.w;
  return [
    { x: right - inset, y: box.y },
    { x: right - inset, y: box.y - reach },
    { x: right + reach, y: box.y - reach },
    { x: right + reach, y: box.y + drop },
    { x: right, y: box.y + drop },
  ];
}

/** `points` moved `distance` px to the left of their direction, corners mitred, so an orthogonal route stays orthogonal and its ends stay on the same box sides. */
export function offsetPath(points: Point[], distance: number): Point[] {
  if (distance === 0 || points.length < 2) return points;
  const normals = points.slice(1).map((q, i) => {
    const length = Math.hypot(q.x - points[i].x, q.y - points[i].y) || 1;
    return { x: (points[i].y - q.y) / length, y: (q.x - points[i].x) / length };
  });
  return points.map((p, i) => {
    const a = normals[Math.max(0, i - 1)];
    const b = normals[Math.min(normals.length - 1, i)];
    const same = Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
    const shift = same ? a : { x: a.x + b.x, y: a.y + b.y };
    return { x: p.x + shift.x * distance, y: p.y + shift.y * distance };
  });
}

/** Corners of the polygon that stands for a turned ellipse; its sides stay within a quarter of a percent of the curve. */
const ELLIPSE_CORNERS = 48;

/** The outline of `item` before turning, as a polygon in its own coordinates. */
function polygonOf({ w, h }: Box, outline: ConnectorOutline): Point[] {
  if (Array.isArray(outline)) return outline;
  if (outline === "box") return [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  if (outline === "diamond") return [{ x: w / 2, y: 0 }, { x: w, y: h / 2 }, { x: w / 2, y: h }, { x: 0, y: h / 2 }];
  return Array.from({ length: ELLIPSE_CORNERS }, (_, i) => {
    const angle = (2 * Math.PI * i) / ELLIPSE_CORNERS;
    return { x: (w / 2) * (1 + Math.cos(angle)), y: (h / 2) * (1 + Math.sin(angle)) };
  });
}

/**
 * The outline a connector ends on (see `shapeGeometry`): notes, text, frames, ink and images end on their box. That of
 * a turned item is a polygon. Either lies in the box around the item, its `outerBox`.
 */
function outlineOf(item: BoxItem): ConnectorOutline {
  const outline = item.kind === "shape" && item.w > 0 && item.h > 0 ? shapeGeometry(item.shape, item.w, item.h).outline : "box";
  if (!item.angle) return outline;
  const outer = outerBox(item);
  const middle = { x: item.w / 2, y: item.h / 2 };
  const [dx, dy] = [(outer.w - item.w) / 2, (outer.h - item.h) / 2];
  return polygonOf(item, outline).map((p) => {
    const turned = rotatePoint(p, middle, item.angle!);
    return { x: turned.x + dx, y: turned.y + dy };
  });
}

/** Where the ray from `origin` (inside `box`) toward `target` leaves the box. */
function exitBox(box: Box, origin: Point, target: Point): Point {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const tx = dx > 0 ? (box.x + box.w - origin.x) / dx : dx < 0 ? (box.x - origin.x) / dx : Infinity;
  const ty = dy > 0 ? (box.y + box.h - origin.y) / dy : dy < 0 ? (box.y - origin.y) / dy : Infinity;
  const t = Math.min(tx, ty);
  return Number.isFinite(t) ? { x: origin.x + dx * t, y: origin.y + dy * t } : origin;
}

/** The ray parameter where `origin + t·(target − origin)` leaves the ellipse or diamond inscribed in `box`, in the box's unit coordinates. */
function exitParameter(shape: "ellipse" | "diamond", u: number, v: number, a: number, b: number): number | undefined {
  if (shape === "ellipse") {
    const A = a * a + b * b;
    const B = 2 * (u * a + v * b);
    const C = u * u + v * v - 1;
    return A === 0 ? undefined : (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A);
  }
  let best: number | undefined;
  for (const sx of [1, -1]) {
    for (const sy of [1, -1]) {
      const slope = sx * a + sy * b;
      if (slope <= 0) continue;
      const t = (1 - sx * u - sy * v) / slope;
      if (t >= 0 && sx * (u + t * a) >= -1e-9 && sy * (v + t * b) >= -1e-9 && (best === undefined || t < best)) best = t;
    }
  }
  return best;
}

/** True when `p` lies on or inside the item's outline. */
function insideOutline(item: BoxItem, p: Point): boolean {
  const box = outerBox(item);
  if (p.x < box.x || p.x > box.x + box.w || p.y < box.y || p.y > box.y + box.h) return false;
  const shape = outlineOf(item);
  if (shape === "box") return true;
  if (Array.isArray(shape)) return insidePolygon(shape, { x: p.x - box.x, y: p.y - box.y });
  const u = Math.abs((p.x - box.x - box.w / 2) / (box.w / 2));
  const v = Math.abs((p.y - box.y - box.h / 2) / (box.h / 2));
  return shape === "ellipse" ? u * u + v * v <= 1 + 1e-9 : u + v <= 1 + 1e-9;
}

/** Where the ray from `origin` (inside the item) toward `target` leaves the item's outline: its box, ellipse, diamond or polygon. */
function exitPoint(item: BoxItem, origin: Point, target: Point): Point {
  const box = outerBox(item);
  const shape = outlineOf(item);
  if (shape === "box") return exitBox(box, origin, target);
  if (Array.isArray(shape)) {
    const t = polygonExit(shape, { x: origin.x - box.x, y: origin.y - box.y }, { x: target.x - origin.x, y: target.y - origin.y });
    return t === undefined ? exitBox(box, origin, target) : { x: origin.x + (target.x - origin.x) * t, y: origin.y + (target.y - origin.y) * t };
  }
  const rx = box.w / 2;
  const ry = box.h / 2;
  const t = exitParameter(shape, (origin.x - box.x - rx) / rx, (origin.y - box.y - ry) / ry, (target.x - origin.x) / rx, (target.y - origin.y) / ry);
  return t === undefined ? origin : { x: origin.x + (target.x - origin.x) * t, y: origin.y + (target.y - origin.y) * t };
}

/**
 * Where a line from inside `item` at `p` toward `next` leaves its outline, for an end moved along a side; `p` itself
 * on boxes. The middle line of a thin turned item runs mostly outside it, so there the line is followed from `next`.
 */
export function outlineEnd(item: BoxItem, p: Point, next: Point): Point {
  if (outlineOf(item) === "box") return p;
  const middle = center(item);
  const inside = p.x === next.x ? { x: p.x, y: middle.y } : { x: middle.x, y: p.y };
  if (insideOutline(item, inside)) return exitPoint(item, inside, next);
  const outline = outlineOf(item);
  if (!item.angle || !Array.isArray(outline) || insideOutline(item, next)) return p;
  const box = outerBox(item);
  const direction = { x: p.x - next.x, y: p.y - next.y };
  const t = polygonExit(outline, { x: next.x - box.x, y: next.y - box.y }, direction);
  return t === undefined ? p : { x: next.x + direction.x * t, y: next.y + direction.y * t };
}

/** Where a line from the middle of `item` toward `target` leaves its outline. */
export const outlineToward = (item: BoxItem, target: Point): Point => exitPoint(item, center(item), target);

/** `points`, which end on the boxes around `from` and `to`, with ends on their outlines where those are turned. */
function endingOnTurned(points: Point[], from: BoxItem, to: BoxItem): Point[] {
  const ending = (item: BoxItem, p: Point, next: Point): Point =>
    !item.angle ? p : insideOutline(item, next) ? exitPoint(item, next, p) : outlineEnd(item, p, next);
  if ((!from.angle && !to.angle) || points.length < 2) return points;
  const last = points.length - 1;
  const ends = [ending(from, points[0], points[1]), ending(to, points[last], points[last - 1])];
  return points.map((p, i) => (i === 0 ? ends[0] : i === last ? ends[1] : p));
}

/** The ends of a straight connector between the centres: on the box for boxes (as `connectorEndpoints`), on the outline for other shapes. */
export function outlineEndpoints(from: BoxItem, to: BoxItem): [Point, Point] {
  const [p, q] = connectorEndpoints(from, to);
  const a = center(from);
  const b = center(to);
  if (a.x === b.x && a.y === b.y) return [p, q];
  return [outlineOf(from) === "box" ? p : exitPoint(from, a, b), outlineOf(to) === "box" ? q : exitPoint(to, b, a)];
}

/** A straight connector parallel to the centre line, `distance` px to its left; an end whose item is too small for the lane starts beside it. */
export function straightLane(from: BoxItem, to: BoxItem, distance: number): Point[] {
  const a = center(from);
  const b = center(to);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (distance === 0 || length === 0) return outlineEndpoints(from, to);
  const shift = { x: ((a.y - b.y) / length) * distance, y: ((b.x - a.x) / length) * distance };
  const a2 = { x: a.x + shift.x, y: a.y + shift.y };
  const b2 = { x: b.x + shift.x, y: b.y + shift.y };
  return [insideOutline(from, a2) ? exitPoint(from, a2, b2) : a2, insideOutline(to, b2) ? exitPoint(to, b2, a2) : b2];
}

/**
 * The one route every connector between `from` and `to` follows when several join them: routed from the item with
 * the lower id with room for an arrowhead at both ends, and reversed for connectors running the other way, so their
 * lanes mirror each other instead of taking routes of their own. It keeps `spread` further from obstacles, so the
 * outermost lane still clears them; its area grows by as much, since boxes that near can now change it.
 */
function sharedRoute(from: BoxItem, to: BoxItem, items: Item[], spread: number): Route {
  const forward = from.id < to.id;
  const [a, b] = forward ? [from, to] : [to, from];
  const obstacles = routeObstacles(items, a, b).map((box) => padded(box, spread));
  const route = routeConnector(a, b, obstacles, true);
  const points = forward ? route.points : [...route.points].reverse();
  return { ...route, points, area: padded(route.area, spread) };
}

export type ConnectorGeometry = { points: Point[]; label: Point; area?: Box; blocked?: true };

/**
 * Everything a connector draws: its points, where its label goes and, for routed ones, the area whose changes
 * re-route it. Self-loops get `selfLoop`; a straight connector too short to show its arrowhead (touching or
 * almost touching items) is routed like an angled one; parallel connectors run in their `lane`.
 */
export function connectorGeometry(
  route: ConnectorRoute,
  from: BoxItem,
  to: BoxItem,
  items: Item[],
  lane: Lane = NO_LANE,
  ends: ConnectorEnds = "end",
): ConnectorGeometry {
  if (from.id === to.id) {
    const points = endingOnTurned(selfLoop(from, lane.loop), from, to);
    return { points, label: pointAtFraction(points, lane.at) };
  }
  const nested = containsBox(from, to) || containsBox(to, from);
  const [p, q] = outlineEndpoints(from, to);
  const routed =
    route !== "straight" || (!nested && Math.hypot(q.x - p.x, q.y - p.y) < ARROW_LENGTH)
      ? lane.spread > 0
        ? sharedRoute(from, to, items, lane.spread)
        : routeConnector(from, to, routeObstacles(items, from, to), ends === "both")
      : undefined;
  const points = routed ? endingOnTurned(offsetPath(routed.points, lane.offset), from, to) : straightLane(from, to, lane.offset);
  return { points, label: pointAtFraction(points, lane.at), area: routed?.area, ...(routed?.blocked ? { blocked: true as const } : {}) };
}

const samePath = (a: Point[], b: Point[]): boolean => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);

/** Whether the orthogonal line `points` runs through the inside of `box`, not just along its edge. */
const runsThrough = (points: Point[], box: Box): boolean =>
  points.slice(1).some(
    (q, i) =>
      Math.max(points[i].x, q.x) > box.x &&
      Math.min(points[i].x, q.x) < box.x + box.w &&
      Math.max(points[i].y, q.y) > box.y &&
      Math.min(points[i].y, q.y) < box.y + box.h,
  );

/**
 * The items that explain why a connector takes its route. Starts from the route with nothing in the way and adds what
 * that comes too close to, until the result is the actual route or is clear of everything else. Empty for connectors
 * that avoid nothing: straight ones, self-loops and those between an item and its container.
 */
export function routeShapers(route: ConnectorRoute, from: BoxItem, to: BoxItem, items: Item[], lane: Lane = NO_LANE, ends: ConnectorEnds = "end"): BoxItem[] {
  if (from.id === to.id || containsBox(from, to) || containsBox(to, from)) return [];
  const shared = { ...lane, offset: 0 };
  const actual = connectorGeometry(route, from, to, items, shared, ends);
  if (!actual.area) return [];
  const shapers: BoxItem[] = [];
  let others = routeObstacles(items, from, to);
  for (;;) {
    const { points } = connectorGeometry(route, from, to, shapers, shared, ends);
    if (samePath(points, actual.points)) return shapers;
    const inTheWay = new Set(others.filter((item) => runsThrough(points, padded(item, ROUTE_PADDING + lane.spread))));
    if (inTheWay.size === 0) return shapers;
    shapers.push(...inTheWay);
    others = others.filter((item) => !inTheWay.has(item));
  }
}

/**
 * Items that the label of a connector between `from` and `to` should not overlap:
 * what its route avoids plus the connected items themselves, but nothing that contains one of them.
 */
export function labelObstacles(items: Item[], from: BoxItem, to: BoxItem): BoxItem[] {
  const ends = from.id === to.id ? [from] : [from, to].filter((end) => !containsBox(end, end === from ? to : from));
  return [...routeObstacles(items, from, to), ...ends];
}

type Run = [start: number, end: number];

/** The stretches of the polyline `points`, as lengths from its start, that run inside one of `boxes`; sorted and merged. */
function runsInside(points: Point[], boxes: Box[]): Run[] {
  const runs: Run[] = [];
  let before = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const dx = points[i].x - p.x;
    const dy = points[i].y - p.y;
    const length = Math.hypot(dx, dy);
    for (const box of boxes) {
      let [t0, t1] = [0, 1];
      for (const [d, near, far] of [
        [dx, box.x - p.x, box.x + box.w - p.x],
        [dy, box.y - p.y, box.y + box.h - p.y],
      ]) {
        if (d === 0) {
          if (near >= 0 || far <= 0) t1 = -1;
          continue;
        }
        t0 = Math.max(t0, Math.min(near / d, far / d));
        t1 = Math.min(t1, Math.max(near / d, far / d));
      }
      if (t1 > t0) runs.push([before + t0 * length, before + t1 * length]);
    }
    before += length;
  }
  const merged: Run[] = [];
  for (const run of runs.sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && run[0] <= last[1]) last[1] = Math.max(last[1], run[1]);
    else merged.push(run);
  }
  return merged;
}

/**
 * Where the middle of a label of `size` goes on a connector along `points`: at its `lane`'s position or, if it
 * would overlap one of `obstacles` there, at the nearest position where it does not. Labels of parallel connectors stay in
 * their own stretch of the length, clear of its ends. Without a free position the label stays where it was.
 * Other `labels` are avoided too, unless only a spot on one of them is clear of the obstacles.
 */
export function labelSpot(points: Point[], lane: Lane, size: { w: number; h: number }, obstacles: Box[], labels: Box[] = []): Point {
  const clear = labels.length > 0 ? clearSpot(points, lane, size, [...obstacles, ...labels]) : undefined;
  return clear ?? clearSpot(points, lane, size, obstacles) ?? pointAtFraction(points, lane.at);
}

/** The spot for `labelSpot` that is clear of all `obstacles`, if there is one. */
function clearSpot(points: Point[], lane: Lane, size: { w: number; h: number }, obstacles: Box[]): Point | undefined {
  const length = points.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - points[i].x, q.y - points[i].y), 0);
  const usual = pointAtFraction(points, lane.at);
  if (length === 0) return usual;
  const target = lane.at * length;
  const lanes = (2 * lane.spread) / LANE_GAP + 1;
  const start = target - length / lanes / 2;
  const end = target + length / lanes / 2;
  const borders = lanes === 1 ? [] : [start, end].map((at): Box => ({ ...pointAtFraction(points, at / length), w: 0, h: 0 }));
  /** Position nearest to `target` where the label's middle is outside every box grown by half the label's size. */
  const nearest = (gap: number, limits: Box[]): number | undefined => {
    const boxes = [...obstacles.map((box) => padded(box, gap)), ...limits];
    const runs = runsInside(
      points,
      boxes.map((box) => ({ x: box.x - size.w / 2, y: box.y - size.h / 2, w: box.w + size.w, h: box.h + size.h })),
    );
    const covering = runs.find(([a, b]) => a < target && target < b);
    if (!covering) return target;
    const free = covering.filter((at) => at > start && at < end);
    return free.sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
  };
  if (nearest(0, []) === target) return usual;
  const at = nearest(LABEL_GAP, borders) ?? nearest(0, borders);
  return at === undefined ? undefined : pointAtFraction(points, at / length);
}
