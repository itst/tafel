import { describe, expect, it } from "vitest";
import { containsBox, createBoxItem, intersects, SHAPE_KINDS, type Box, type BoxItem, type ConnectorItem, type Item, type Point } from "../board/model";
import {
  ARROW_LENGTH,
  connectorGeometry,
  connectorLanes,
  LANE_GAP,
  outlineEndpoints,
  ROUTE_PADDING,
  ROUTE_STUB,
  routeConnector,
  selfLoop,
  TIGHT_PADDING,
  type Route,
} from "./route";
import { shapeGeometry } from "../board/shapes";

/** Generated layouts each rule is checked on. */
const RUNS = 1500;

type Random = () => number;
/** The endpoints of one connector and the boxes it should avoid. */
type Layout = { from: Box; to: Box; obstacles: Box[] };

function seeded(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/**
 * A dense layout on whole numbers, mixing in what broke routing before: edges on a shared grid, zero-size and 2 px
 * thin boxes, touching and close endpoints, nested endpoints, obstacles between or overlapping the endpoints, and
 * coordinates in the millions.
 */
function generate(random: Random): Layout {
  const int = (lo: number, hi: number): number => lo + Math.floor(random() * (hi - lo + 1));
  const chance = (p: number): boolean => random() < p;
  const grid = chance(0.5) ? 20 : 1;
  const snap = (v: number): number => grid * Math.round(v / grid);
  const size = (): number => (chance(0.1) ? (chance(0.5) ? 0 : 2) : Math.max(grid, snap(int(20, 240))));
  const base = chance(0.1) ? { x: 5_000_000, y: -3_000_000 } : { x: 0, y: 0 };
  const box = (): Box => ({ x: base.x + snap(int(0, 1000)), y: base.y + snap(int(0, 1000)), w: size(), h: size() });

  const from = box();
  const to = box();
  const placement = int(0, 5);
  if (placement === 1) Object.assign(to, { x: from.x + from.w, y: from.y + int(-60, 60) });
  if (placement === 2) Object.assign(to, { y: from.y, h: from.h });
  if (placement === 3) Object.assign(to, { x: from.x + from.w + int(0, 40), y: from.y + int(-20, 20) });
  if (placement === 4 && from.w > 40 && from.h > 40) Object.assign(to, { x: from.x + 10, y: from.y + 10, w: from.w / 2, h: from.h / 2 });

  const obstacles = Array.from({ length: int(0, 12) }, (): Box => {
    const obstacle = box();
    const kind = int(0, 5);
    if (kind === 1) {
      obstacle.x = Math.round((from.x + from.w / 2 + to.x + to.w / 2) / 2 - obstacle.w / 2);
      obstacle.y = Math.round((from.y + from.h / 2 + to.y + to.h / 2) / 2 - obstacle.h / 2);
    }
    if (kind === 2) Object.assign(obstacle, { x: from.x + from.w - 10, y: from.y + int(-20, 20) });
    return obstacle;
  });
  return { from, to, obstacles };
}

/** Ways to make a layout simpler: drop an obstacle, or move one coordinate to 0, a multiple of 10 or half way to 0. */
function* simpler({ from, to, obstacles }: Layout): Generator<Layout> {
  for (let i = 0; i < obstacles.length; i++) yield { from, to, obstacles: obstacles.filter((_, j) => j !== i) };
  const boxes = [from, to, ...obstacles];
  for (let i = 0; i < boxes.length; i++) {
    for (const key of ["x", "y", "w", "h"] as const) {
      const value = boxes[i][key];
      for (const next of new Set([0, 10 * Math.round(value / 10), Math.trunc(value / 2)])) {
        if (next === value) continue;
        const changed = boxes.map((box, j) => (j === i ? { ...box, [key]: next } : box));
        yield { from: changed[0], to: changed[1], obstacles: changed.slice(2) };
      }
    }
  }
}

/** The smallest layout reachable by `simpler` steps for which `fails` still holds. */
function shrink(layout: Layout, fails: (layout: Layout) => boolean): Layout {
  let current = layout;
  for (let attempts = 0, progress = true; progress && attempts < 5000; ) {
    progress = false;
    for (const candidate of simpler(current)) {
      attempts++;
      if (fails(candidate)) {
        current = candidate;
        progress = true;
        break;
      }
    }
  }
  return current;
}

/** The layout as a board: rectangles named from, to and obstacle n, and an angled connector from `from` to `to`. */
function asBoard({ from, to, obstacles }: Layout): string {
  const rect = (id: string, box: Box): BoxItem => ({ ...createBoxItem("rect", box, id), id });
  const connector: ConnectorItem = { id: "connector", kind: "connector", from: "from", to: "to", color: "#90a4ae", route: "angled" };
  const items = [...obstacles.map((box, i) => rect(`obstacle ${i + 1}`, box)), rect("from", from), rect("to", to), connector];
  return JSON.stringify({ format: "tafel", version: 1, name: "Routing failure", items });
}

/**
 * Checks a rule `route.ts` promises on `RUNS` generated layouts. The first failing layout is shrunk to the smallest
 * one that still fails and reported with its seed, as a `.tafel.json` board that Tafel can import to look at it.
 */
function holdsFor(rule: (layout: Layout) => string | undefined, generateLayout = generate): void {
  for (let seed = 1; seed <= RUNS; seed++) {
    const layout = generateLayout(seeded(seed));
    const failure = rule(layout);
    if (failure === undefined) continue;
    const small = shrink(layout, (candidate) => rule(candidate) !== undefined);
    expect.fail(`Seed ${seed}: ${rule(small)}\nSmallest failing layout as a board:\n${asBoard(small)}\nAs generated: ${failure}\n${asBoard(layout)}`);
  }
}

const segments = (points: Point[]): [Point, Point][] => points.slice(1).map((q, i) => [points[i], q]);
const length = ([p, q]: [Point, Point]): number => Math.hypot(q.x - p.x, q.y - p.y);
const padded = (box: Box, p: number): Box => ({ x: box.x - p, y: box.y - p, w: box.w + 2 * p, h: box.h + 2 * p });
const show = (points: Point[]): string => points.map((p) => `(${p.x}, ${p.y})`).join(" ");
const nested = ({ from, to }: Layout): boolean => containsBox(from, to) || containsBox(to, from);
const route = ({ from, to, obstacles }: Layout): Route => routeConnector(from, to, obstacles);

const onBorder = (p: Point, box: Box): boolean =>
  ((p.x === box.x || p.x === box.x + box.w) && p.y >= box.y && p.y <= box.y + box.h) ||
  ((p.y === box.y || p.y === box.y + box.h) && p.x >= box.x && p.x <= box.x + box.w);

/** Whether the horizontal or vertical segment runs through the inside of `box`, not just along its edge. */
const entersBox = ([p, q]: [Point, Point], box: Box): boolean =>
  Math.max(p.x, q.x) > box.x &&
  Math.min(p.x, q.x) < box.x + box.w &&
  Math.max(p.y, q.y) > box.y &&
  Math.min(p.y, q.y) < box.y + box.h;

describe("routed connectors on generated layouts", () => {
  it("use only horizontal and vertical segments", () => {
    holdsFor((layout) => {
      const { points } = route(layout);
      const slanted = segments(points).find(([p, q]) => p.x !== q.x && p.y !== q.y);
      return slanted && `slanted segment in ${show(points)}`;
    });
  });

  it("start on the border of `from` and end on the border of `to`", () => {
    holdsFor((layout) => {
      const { points } = route(layout);
      if (!onBorder(points[0], layout.from)) return `starts off its item: ${show(points)}`;
      if (!onBorder(points[points.length - 1], layout.to)) return `ends off its item: ${show(points)}`;
      return undefined;
    });
  });

  it("stay clear of obstacles unless blocked or the obstacle crowds an endpoint", () => {
    holdsFor((layout) => {
      if (nested(layout)) return undefined;
      const { points, blocked } = route(layout);
      if (blocked) return undefined;
      const crowding = [padded(layout.from, ROUTE_PADDING), padded(layout.to, ROUTE_PADDING)];
      for (const obstacle of layout.obstacles) {
        if (crowding.some((area) => intersects(obstacle, area))) continue;
        const clearance = padded(obstacle, TIGHT_PADDING);
        if (segments(points).some((segment) => entersBox(segment, clearance))) {
          return `${show(points)} runs through obstacle ${JSON.stringify(obstacle)}`;
        }
      }
      return undefined;
    });
  });

  it("leave and enter their items on a straight run of at least `ROUTE_STUB`", () => {
    holdsFor((layout) => {
      if (nested(layout)) return undefined;
      const { points, blocked } = route(layout);
      if (blocked) return undefined;
      const runs = segments(points);
      const short = [runs[0], runs[runs.length - 1]].find((run) => length(run) < ROUTE_STUB);
      return short && `end run of ${length(short)} px in ${show(points)}`;
    });
  });

  it("do not change when a box outside their area, padded by `ROUTE_PADDING`, is added", () => {
    holdsFor((layout) => {
      const before = route(layout);
      const { x, y, w, h } = before.area;
      const gap = ROUTE_PADDING + 1;
      const side = 40;
      const probes: Box[] = [
        { x: x - gap - side, y: y + h / 2, w: side, h: side },
        { x: x + w + gap, y: y + h / 2, w: side, h: side },
        { x: x + w / 2, y: y - gap - side, w: side, h: side },
        { x: x + w / 2, y: y + h + gap, w: side, h: side },
      ];
      for (const probe of probes) {
        const after = route({ ...layout, obstacles: [...layout.obstacles, probe] });
        if (show(after.points) !== show(before.points)) {
          return `a box at ${JSON.stringify(probe)} changed ${show(before.points)} into ${show(after.points)}`;
        }
      }
      return undefined;
    });
  });

  it("move with their items", () => {
    const dx = 1_000_000;
    const dy = -777_777;
    const shift = (box: Box): Box => ({ ...box, x: box.x + dx, y: box.y + dy });
    holdsFor((layout) => {
      const { points } = route(layout);
      const moved = route({ from: shift(layout.from), to: shift(layout.to), obstacles: layout.obstacles.map(shift) });
      const expected = points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      return show(moved.points) === show(expected) ? undefined : `${show(points)} moved became ${show(moved.points)}`;
    });
  });

  it("are the same every time", () => {
    holdsFor((layout) => {
      const first = show(route(layout).points);
      const second = show(route(layout).points);
      return first === second ? undefined : `${first} then ${second}`;
    });
  });
});

/** The item's box as a sticky note or one of the shapes, chosen by `random`. */
function asItem(id: string, box: Box, random: Random): BoxItem {
  const kinds = ["sticky", ...SHAPE_KINDS] as const;
  return { ...createBoxItem(kinds[Math.floor(random() * kinds.length)], box), id };
}

const shapeOf = (item: BoxItem): string => (item.kind === "shape" ? item.shape : item.kind);

/** Distance from `p` to the outline a connector ends on (see `shapeGeometry`). */
function distanceToOutline(item: BoxItem, p: Point): number {
  const outline = item.kind === "shape" && item.w > 0 && item.h > 0 ? shapeGeometry(item.shape, item.w, item.h).outline : "box";
  const local = { x: p.x - item.x, y: p.y - item.y };
  if (outline === "ellipse" || outline === "diamond") {
    const u = Math.abs(local.x / (item.w / 2) - 1);
    const v = Math.abs(local.y / (item.h / 2) - 1);
    return Math.abs((outline === "ellipse" ? Math.hypot(u, v) : u + v) - 1) * Math.min(item.w, item.h) / 2;
  }
  const polygon = outline === "box" ? [{ x: 0, y: 0 }, { x: item.w, y: 0 }, { x: item.w, y: item.h }, { x: 0, y: item.h }] : outline;
  return Math.min(...polygon.map((a, i) => distanceToSegment(local, a, polygon[(i + 1) % polygon.length])));
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = dx === 0 && dy === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function distanceBetween(a: Point[], b: Point[]): number {
  return Math.min(...segments(a).flatMap(([p, q]) => segments(b).flatMap(([r, s]) => segmentGap(p, q, r, s))));
}

/** Distance between two segments: 0 when they cross, else the shortest from an end of one to the other. */
function segmentGap(p: Point, q: Point, r: Point, s: Point): number {
  const side = (a: Point, b: Point, c: Point): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) return 0;
  return Math.min(distanceToSegment(p, r, s), distanceToSegment(q, r, s), distanceToSegment(r, p, q), distanceToSegment(s, p, q));
}

describe("connector geometry on generated layouts", () => {
  it("ends straight connectors on the outline of both items", () => {
    holdsFor((layout) => {
      if (nested(layout)) return undefined;
      const random = seeded(layout.from.x + 7 * layout.to.y + 1);
      const from = asItem("from", layout.from, random);
      const to = asItem("to", layout.to, random);
      const [p, q] = outlineEndpoints(from, to);
      if (Math.hypot(q.x - p.x, q.y - p.y) < ARROW_LENGTH) return undefined;
      const { points } = connectorGeometry("straight", from, to, [from, to]);
      const [start, end] = [points[0], points[points.length - 1]];
      if (distanceToOutline(from, start) > 1e-6) return `starts ${distanceToOutline(from, start)} px off the ${shapeOf(from)}`;
      if (distanceToOutline(to, end) > 1e-6) return `ends ${distanceToOutline(to, end)} px off the ${shapeOf(to)}`;
      return undefined;
    });
  });

  it("draws self-loops outside their item, nested loops `LANE_GAP` apart where the item has room", () => {
    holdsFor(({ from }) => {
      const loops = [0, 1, 2].map((index) => selfLoop(from, index));
      for (const loop of loops) {
        if (!onBorder(loop[0], from) || !onBorder(loop[loop.length - 1], from)) return `loop ends off the item: ${show(loop)}`;
        if (segments(loop).some((segment) => entersBox(segment, from))) return `loop runs through its item: ${show(loop)}`;
      }
      const room = (side: number): boolean => side / 4 + (loops.length - 1) * LANE_GAP <= side;
      if (!room(from.w) || !room(from.h)) return undefined;
      for (let k = 1; k < loops.length; k++) {
        const gap = distanceBetween(loops[k - 1], loops[k]);
        if (gap < LANE_GAP - 1e-6) return `loops ${k - 1} and ${k} are ${gap} px apart on ${JSON.stringify(from)}`;
      }
      return undefined;
    });
  });

  it("keeps parallel connectors between the same items `LANE_GAP` apart", () => {
    holdsFor((layout) => {
      if (nested(layout)) return undefined;
      const random = seeded(layout.to.x + 13 * layout.from.y + 1);
      const from = asItem("from", layout.from, random);
      const to = asItem("to", layout.to, random);
      const route = random() < 0.5 ? "straight" : "angled";
      const connectors = pairedConnectors(3, route, random);
      const items: Item[] = [from, to, ...connectors];
      const lanes = connectorLanes(items);
      const byLane = connectors
        .map((connector) => {
          const [a, b] = connector.from === "from" ? [from, to] : [to, from];
          const lane = lanes.get(connector.id)!;
          const forward = connector.from < connector.to;
          return { offset: forward ? lane.offset : -lane.offset, points: connectorGeometry(route, a, b, items, lane).points };
        })
        .sort((a, b) => a.offset - b.offset);
      const sharedRoute = byLane.find((lane) => lane.offset === 0)!.points;
      const widestOffset = Math.max(...byLane.map((lane) => Math.abs(lane.offset)));
      const noRoomForLanes = segments(sharedRoute).slice(1, -1).some((segment) => length(segment) < 2 * widestOffset);
      if (noRoomForLanes) return undefined;
      for (let k = 1; k < byLane.length; k++) {
        const gap = distanceBetween(byLane[k - 1].points, byLane[k].points);
        if (gap < LANE_GAP - 1e-6) return `${route} lanes ${k - 1} and ${k} are ${gap} px apart`;
      }
      return undefined;
    });
  });

  it("keeps every lane of angled parallel connectors clear of obstacles", () => {
    holdsFor((layout) => {
      if (nested(layout)) return undefined;
      const random = seeded(layout.from.x + 31 * layout.to.y + 1);
      const from = asItem("from", layout.from, random);
      const to = asItem("to", layout.to, random);
      const obstacles = layout.obstacles.map((box, i) => asItem(`obstacle ${i + 1}`, box, random));
      const connectors = pairedConnectors(2 + Math.floor(random() * 4), "angled", random);
      const items: Item[] = [...obstacles, from, to, ...connectors];
      const lanes = connectorLanes(items);
      const widestOffset = Math.max(...connectors.map((connector) => Math.abs(lanes.get(connector.id)!.offset)));
      const crowding = [padded(from, ROUTE_PADDING + widestOffset), padded(to, ROUTE_PADDING + widestOffset)];
      for (const connector of connectors) {
        const [a, b] = connector.from === "from" ? [from, to] : [to, from];
        const { points, blocked } = connectorGeometry("angled", a, b, items, lanes.get(connector.id));
        if (blocked) continue;
        for (const obstacle of obstacles) {
          if (crowding.some((area) => intersects(obstacle, area))) continue;
          if (segments(points).some((segment) => entersBox(segment, padded(obstacle, TIGHT_PADDING)))) {
            return `lane ${show(points)} of ${connectors.length} runs through ${JSON.stringify(boxOf(obstacle))}`;
          }
        }
      }
      return undefined;
    });
  });
});

/** `count` connectors between the items "from" and "to", each running either way. */
function pairedConnectors(count: number, route: "straight" | "angled", random: Random): ConnectorItem[] {
  return Array.from({ length: count }, (_, k): ConnectorItem => {
    const ends = random() < 0.5 ? { from: "from", to: "to" } : { from: "to", to: "from" };
    return { id: `c${k}`, kind: "connector", ...ends, color: "#90a4ae", ...(route === "angled" ? { route } : {}) };
  });
}

const boxOf = ({ x, y, w, h }: Box): Box => ({ x, y, w, h });
