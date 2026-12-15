import { describe, expect, it } from "vitest";
import { connectorEndpoints, createBoxItem, intersects, type Box, type BoxItem, type Item, type Point } from "./model";
import {
  ARROW_LENGTH,
  connectorGeometry,
  connectorLanes,
  LABEL_GAP,
  labelObstacles,
  labelSpot,
  LANE_GAP,
  nearestFraction,
  NO_LANE,
  offsetPath,
  outlineEndpoints,
  selfLoop,
  straightLane,
} from "./route";
import { ARROW_ROOM, isObstacle, pathData, pointAtFraction, pointAtHalfLength, routeConnector, routeObstacles, routeOrthogonal, searchArea } from "./route";

const b = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const pad = (box: Box, p: number): Box => ({ x: box.x - p, y: box.y - p, w: box.w + 2 * p, h: box.h + 2 * p });
const segments = (points: Point[]): [Point, Point][] => points.slice(1).map((q, i) => [points[i], q]);
const crosses = ([p, q]: [Point, Point], box: Box): boolean =>
  Math.max(p.x, q.x) > box.x &&
  Math.min(p.x, q.x) < box.x + box.w &&
  Math.max(p.y, q.y) > box.y &&
  Math.min(p.y, q.y) < box.y + box.h &&
  (p.x === q.x ? p.x > box.x && p.x < box.x + box.w : p.y > box.y && p.y < box.y + box.h);
const item = (kind: "sticky" | "rect" | "frame", id: string, x: number, y: number, w = 100, h = 100): BoxItem => ({
  ...createBoxItem(kind, { x, y, w, h }),
  id,
});
const find = (items: Item[], id: string): BoxItem => items.find((it) => it.id === id) as BoxItem;

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

describe("routeOrthogonal", () => {
  it("goes straight between horizontally aligned items with nothing between", () => {
    expect(routeOrthogonal(b(0, 0, 100, 100), b(300, 0, 100, 100), [])).toEqual([
      { x: 100, y: 50 },
      { x: 300, y: 50 },
    ]);
  });
  it("uses only horizontal and vertical segments", () => {
    const points = routeOrthogonal(b(0, 0, 100, 100), b(300, 300, 100, 100), []);
    expect(segments(points).every(([p, q]) => p.x === q.x || p.y === q.y)).toBe(true);
  });
  it("goes around an obstacle in the way", () => {
    const wall = b(150, -100, 50, 300);
    const points = routeOrthogonal(b(0, 0, 100, 100), b(300, 0, 100, 100), [wall]);
    expect(segments(points).some((s) => crosses(s, pad(wall, 16)))).toBe(false);
    expect(points[0].x === 100 || points[0].y === 0 || points[0].y === 100).toBe(true);
  });
  it("prefers fewer bends over a slightly shorter path", () => {
    const points = routeOrthogonal(b(0, 0, 100, 100), b(300, 40, 100, 100), []);
    expect(points.length).toBe(4);
  });
  it("is deterministic", () => {
    const args: [Box, Box, Box[]] = [b(0, 0, 100, 100), b(300, 300, 100, 100), [b(150, 150, 60, 60)]];
    expect(routeOrthogonal(...args)).toEqual(routeOrthogonal(...args));
  });
  it("falls back to an obstacle-ignoring path when boxed in", () => {
    const cage = [b(-60, -60, 220, 30), b(-60, 130, 220, 30), b(-60, -60, 30, 220), b(130, -60, 30, 220)];
    const points = routeOrthogonal(b(0, 0, 100, 100), b(400, 0, 100, 100), cage);
    expect(points.length).toBeGreaterThanOrEqual(2);
    expect(segments(points).every(([p, q]) => p.x === q.x || p.y === q.y)).toBe(true);
  });
  it("still connects touching and overlapping items", () => {
    expect(routeOrthogonal(b(0, 0, 100, 100), b(100, 0, 100, 100), []).length).toBeGreaterThanOrEqual(2);
    expect(routeOrthogonal(b(0, 0, 100, 100), b(50, 50, 100, 100), []).length).toBeGreaterThanOrEqual(2);
  });
  it("finds an obstacle outside the first search area by retrying with all obstacles", () => {
    const wall = b(150, -1000, 50, 2000);
    const points = routeOrthogonal(b(0, 0, 100, 100), b(300, 0, 100, 100), [wall]);
    expect(segments(points).every(([p, q]) => p.x === q.x || p.y === q.y)).toBe(true);
  });
});

describe("routeObstacles", () => {
  it("excludes frames, ink, endpoints and their containers from obstacles", () => {
    const items = [
      item("frame", "f", -50, -50, 600, 300),
      item("sticky", "a", 0, 0),
      item("sticky", "z", 300, 0),
      item("rect", "big", -20, -20, 200, 200),
      item("sticky", "o", 150, 0, 50, 100),
    ];
    expect(routeObstacles(items, find(items, "a"), find(items, "z")).map((it) => it.id)).toEqual(["o"]);
  });
});

describe("pathData", () => {
  it("rounds corners with a clamped radius", () => {
    expect(pathData([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], "rounded")).toBe("M0 0L88 0Q100 0 100 12L100 100");
    expect(pathData([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 100 }], "rounded")).toBe("M0 0L5 0Q10 0 10 5L10 100");
  });
  it("draws sharp corners for angled routes", () => {
    expect(pathData([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], "angled")).toBe("M0 0L100 0L100 100");
  });
});

describe("pointAtHalfLength", () => {
  it("finds the point at half the path length", () => {
    expect(pointAtHalfLength([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }])).toEqual({ x: 100, y: 0 });
  });
});

describe("routeOrthogonal arrow room", () => {
  it("ends with a straight run long enough for the arrowhead after a bend", () => {
    const points = routeOrthogonal(b(78, 36, 160, 160), b(655, 30, 160, 160), [b(363, 71, 180, 110)]);
    const [p, q] = points.slice(-2);
    expect(points.length).toBeGreaterThan(2);
    expect(Math.abs(q.x - p.x) + Math.abs(q.y - p.y)).toBeGreaterThanOrEqual(ARROW_ROOM);
  });
  it("still routes between close items", () => {
    const points = routeOrthogonal(b(0, 0, 100, 100), b(130, 60, 100, 100), []);
    expect(segments(points).every(([p, q]) => p.x === q.x || p.y === q.y)).toBe(true);
    const end = points[points.length - 1];
    expect(end.x === 130 || end.x === 230 || end.y === 60 || end.y === 160).toBe(true);
  });
});

describe("routeOrthogonal midlines", () => {
  it("bends in the middle of the gap between the endpoints", () => {
    expect(routeOrthogonal(b(0, 0, 100, 100), b(300, 60, 100, 100), [])).toEqual([
      { x: 100, y: 50 },
      { x: 200, y: 50 },
      { x: 200, y: 110 },
      { x: 300, y: 110 },
    ]);
  });
});

describe("review fixes", () => {
  it("connects a note to the shape it sits on across the shortest gap", () => {
    expect(routeOrthogonal(b(100, 100, 100, 100), b(0, 0, 400, 400), [])).toEqual([
      { x: 150, y: 100 },
      { x: 150, y: 0 },
    ]);
    expect(routeOrthogonal(b(0, 0, 400, 400), b(100, 100, 100, 100), [])).toEqual([
      { x: 150, y: 0 },
      { x: 150, y: 100 },
    ]);
  });
  it("routes out of a cluster with small gaps without crossing the neighbours", () => {
    const neighbours = [b(120, 0, 100, 100), b(-120, 0, 100, 100), b(0, 120, 100, 100), b(0, -120, 100, 100)];
    const points = routeOrthogonal(b(0, 0, 100, 100), b(600, 600, 100, 100), neighbours);
    expect(segments(points).every(([p, q]) => p.x === q.x || p.y === q.y)).toBe(true);
    expect(segments(points).some((s) => neighbours.some((n) => crosses(s, n)))).toBe(false);
  });
  it("makes a failed route depend on every obstacle", () => {
    const cage = [b(-60, -60, 220, 30), b(-60, 130, 220, 30), b(-60, -60, 30, 220), b(130, -60, 30, 220)];
    const far = b(5000, 5000, 100, 100);
    const { area } = routeConnector(b(0, 0, 100, 100), b(400, 0, 100, 100), [...cage, far]);
    expect(area.x + area.w >= far.x + far.w && area.y + area.h >= far.y + far.h).toBe(true);
  });
  it("depends only on the search area when the route was found there", () => {
    expect(routeConnector(b(0, 0, 100, 100), b(300, 0, 100, 100), [b(5000, 5000, 100, 100)]).area).toEqual(
      searchArea(b(0, 0, 100, 100), b(300, 0, 100, 100)),
    );
  });
});

describe("connectors in diagrams", () => {
  const box = (id: string, x: number, y: number, w = 100, h = 60): BoxItem => ({ ...createBoxItem("rect", { x, y, w, h }), id });
  const connector = (id: string, from: string, to: string): Item => ({ id, kind: "connector", from, to, color: "#546e7a" });
  const length = (points: Point[]): number => segments(points).reduce((n, [p, q]) => n + Math.hypot(q.x - p.x, q.y - p.y), 0);
  const last = (points: Point[]): number => Math.hypot(points.at(-1)!.x - points.at(-2)!.x, points.at(-1)!.y - points.at(-2)!.y);

  it("draws a self-loop outside its item, ending with room for the arrowhead", () => {
    const a = box("a", 0, 0);
    const { points, label } = connectorGeometry("straight", a, a, [a]);
    expect(length(points)).toBeGreaterThanOrEqual(4 * ARROW_LENGTH);
    expect(last(points)).toBeGreaterThanOrEqual(ARROW_ROOM);
    expect(points[0].y).toBe(0);
    expect(points.at(-1)!.x).toBe(100);
    expect(label.x >= 0 && label.x <= 100 && label.y >= 0 && label.y <= 60).toBe(false);
  });

  it("nests further self-loops on the same item around the first", () => {
    const [inner, outer] = [selfLoop(b(0, 0, 100, 60), 0), selfLoop(b(0, 0, 100, 60), 1)];
    expect(outer[1].y).toBeLessThan(inner[1].y);
    expect(outer[2].x).toBeGreaterThan(inner[2].x);
  });

  it("routes a straight connector between touching items so its arrow shows", () => {
    const a = box("a", 0, 0);
    const z = box("z", 0, 60);
    const { points } = connectorGeometry("straight", a, z, [a, z]);
    expect(length(points)).toBeGreaterThanOrEqual(ARROW_LENGTH);
    expect(last(points)).toBeGreaterThanOrEqual(ARROW_LENGTH);
  });

  it("keeps an ordinary straight connector as it was", () => {
    const a = box("a", 0, 0);
    const z = box("z", 300, 200);
    expect(connectorGeometry("straight", a, z, [a, z]).points).toEqual(connectorEndpoints(a, z));
  });

  it("puts connectors on the same pair into separate lanes, also when they run in opposite directions", () => {
    const items = [connector("1", "a", "b"), connector("2", "b", "a"), connector("3", "a", "c"), connector("4", "c", "c"), connector("5", "c", "c")];
    const lanes = connectorLanes(items);
    expect(lanes.get("1")).toEqual({ offset: -LANE_GAP / 2, at: 1 / 4, loop: 0, spread: LANE_GAP / 2 });
    expect(lanes.get("2")!.offset).toBe(-LANE_GAP / 2);
    expect(lanes.get("2")!.at).toBeCloseTo(1 / 4);
    expect(lanes.has("3")).toBe(false);
    expect(lanes.get("5")!.loop).toBe(1);
    const a = box("a", 0, 0);
    const z = box("b", 400, 0);
    const there = connectorGeometry("straight", a, z, [a, z], lanes.get("1")).points;
    const back = connectorGeometry("straight", z, a, [a, z], lanes.get("2")).points;
    expect(Math.abs(there[0].y - back[1].y)).toBe(LANE_GAP);
    expect(there[0].x).toBe(100);
  });

  it("offsets orthogonal routes with mitred corners, keeping them orthogonal", () => {
    const moved = offsetPath([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 10);
    expect(moved).toEqual([{ x: 0, y: 10 }, { x: 90, y: 10 }, { x: 90, y: 100 }]);
  });

  it("starts a lane beside an item too small to hold it", () => {
    const [p] = straightLane(box("p", 0, 0, 0, 0), box("q", 200, 0, 0, 0), 8);
    expect(p).toEqual({ x: 0, y: 8 });
  });

  it("still avoids other items when every port of the target is covered", () => {
    const from = b(0, 0, 200, 100);
    const to = b(600, 400, 200, 100);
    const cover = b(560, 360, 280, 180);
    const between = b(300, 0, 100, 600);
    const points = routeOrthogonal(from, to, [cover, between]);
    expect(segments(points).some((s) => crosses(s, between))).toBe(false);
  });
});

describe("connector ends on outlines", () => {
  const item = (id: string, shape: "rect" | "ellipse" | "diamond", x: number, y: number): BoxItem => ({ ...createBoxItem("rect", { x, y, w: 200, h: 100 }), id, shape }) as BoxItem;

  it("ends straight connectors on the ellipse and the diamond, not their boxes", () => {
    const e = item("e", "ellipse", 0, 0);
    const d = item("d", "diamond", 400, 300);
    const [p, q] = outlineEndpoints(e, d);
    expect(((p.x - 100) / 100) ** 2 + ((p.y - 50) / 50) ** 2).toBeCloseTo(1);
    expect(Math.abs(q.x - 500) / 100 + Math.abs(q.y - 350) / 50).toBeCloseTo(1);
  });

  it("keeps rectangles on their box", () => {
    const a = item("a", "rect", 0, 0);
    const z = item("z", "rect", 400, 300);
    expect(outlineEndpoints(a, z)).toEqual(connectorEndpoints(a, z));
  });

  it("leaves room for an arrowhead at the start of routes with arrowheads at both ends", () => {
    const a = item("a", "rect", 0, 0);
    const z = item("z", "rect", 400, 300);
    const { points } = connectorGeometry("angled", a, z, [a, z], undefined, "both");
    expect(Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)).toBeGreaterThanOrEqual(ARROW_ROOM);
  });
});

describe("labelSpot", () => {
  const down = [
    { x: 0, y: 0 },
    { x: 0, y: 400 },
  ];
  const size = { w: 100, h: 20 };

  it("stays in the middle when nothing covers the label, even with an item right beside it", () => {
    expect(labelSpot(down, NO_LANE, size, [b(50, 150, 100, 100)])).toEqual({ x: 0, y: 200 });
  });

  it("moves to the nearest spot clear of the items, a little away from them", () => {
    expect(labelSpot(down, NO_LANE, size, [b(20, 150, 100, 70)])).toEqual({ x: 0, y: 234 });
  });

  it("skips gaps too small for the label", () => {
    expect(labelSpot(down, NO_LANE, size, [b(20, 120, 100, 100), b(20, 235, 100, 100)])).toEqual({ x: 0, y: 106 });
  });

  it("goes flush against an item where there is no room for the distance", () => {
    expect(labelSpot(down, NO_LANE, size, [b(20, 0, 100, 210), b(20, 232, 100, 168)]).y).toBeCloseTo(220);
  });

  it("follows the connector around a corner that an item covers", () => {
    const bent = [
      { x: 0, y: 0 },
      { x: 0, y: 200 },
      { x: 300, y: 200 },
    ];
    const spot = labelSpot(bent, NO_LANE, size, [b(-20, 120, 80, 100)]);
    expect(spot).toEqual({ x: 114, y: 200 });
  });

  it("stays in the middle when there is no free spot", () => {
    expect(labelSpot(down, NO_LANE, size, [b(20, -50, 100, 500)])).toEqual({ x: 0, y: 200 });
  });

  it("keeps the labels of parallel connectors in their own stretch", () => {
    const lane = { ...NO_LANE, spread: LANE_GAP / 2 };
    const cover = [b(20, 80, 100, 115)];
    expect(labelSpot(down, { ...lane, at: 0.25 }, size, cover)).toEqual({ x: 0, y: 66 });
    expect(labelSpot(down, { ...lane, at: 0.75 }, size, [b(20, 205, 100, 115)])).toEqual({ x: 0, y: 334 });
    expect(labelSpot(down, { ...lane, at: 0.25 }, size, [b(20, 0, 100, 185)])).toEqual({ x: 0, y: 100 });
  });
});

describe("labelSpot on generated routes", () => {
  it("is as near to the middle as any clear spot found by trying them all", () => {
    const random = seeded(7);
    const between = (min: number, max: number): number => Math.round(min + random() * (max - min));
    const size = { w: 90, h: 24 };
    let moved = 0;
    for (let n = 0; n < 1000; n++) {
      const boxes = Array.from({ length: 8 }, () => b(between(0, 900), between(0, 900), between(40, 160), between(40, 160)));
      const points = routeOrthogonal(boxes[0], boxes[1], boxes.slice(2));
      const total = segments(points).reduce((sum, [p, q]) => sum + Math.hypot(q.x - p.x, q.y - p.y), 0);
      const covers = (at: Point, gap: number): boolean =>
        boxes.some((box) => intersects(pad(box, gap), b(at.x - size.w / 2, at.y - size.h / 2, size.w, size.h)));
      const clear = Array.from({ length: Math.floor(total) }, (_, at) => at).filter((at) => !covers(pointAtFraction(points, at / total), LABEL_GAP));
      const spot = labelSpot(points, NO_LANE, size, boxes);
      const middle = pointAtHalfLength(points);
      if (!covers(middle, 0)) expect(spot).toEqual(middle);
      else if (clear.length > 0) {
        moved++;
        expect(covers(spot, LABEL_GAP - 0.01)).toBe(false);
        const best = Math.min(...clear.map((at) => Math.abs(at - total / 2)));
        expect(Math.hypot(spot.x - middle.x, spot.y - middle.y)).toBeLessThanOrEqual(best + 0.01);
      }
    }
    expect(moved).toBeGreaterThan(20);
  });
});

describe("labelObstacles", () => {
  it("holds the connected items too, but nothing that contains one of them", () => {
    const items = [
      item("rect", "backdrop", -50, -50, 300, 600),
      item("frame", "frame", -50, -50, 300, 600),
      item("rect", "a", 0, 0),
      item("rect", "b", 0, 400),
      item("sticky", "c", 0, 200),
    ];
    const ids = labelObstacles(items, find(items, "a"), find(items, "b")).map((it) => it.id);
    expect(ids.sort()).toEqual(["a", "b", "c"]);
    expect(labelObstacles(items, find(items, "a"), find(items, "backdrop")).map((it) => it.id)).not.toContain("backdrop");
  });
});

describe("nearestFraction", () => {
  const bent = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 300 },
  ];

  it("is how far along the line its nearest point to a position is", () => {
    expect(nearestFraction(bent, { x: 40, y: -30 })).toBeCloseTo(0.1);
    expect(nearestFraction(bent, { x: 120, y: 100 })).toBeCloseTo(0.5);
  });

  it("stays on the line beyond its ends", () => {
    expect(nearestFraction(bent, { x: -50, y: 10 })).toBe(0);
    expect(nearestFraction(bent, { x: 100, y: 900 })).toBe(1);
  });
});

it("routes around icons", () => {
  expect(isObstacle({ id: "i", kind: "icon", x: 0, y: 0, w: 200, h: 100, path: "M0 0h20v10z", evenOddPath: "", vx: 5, vy: 6, vw: 20, vh: 10, color: "#000000" })).toBe(true);
});

describe("text in the way", () => {
  const text = (content: string, box: Box): BoxItem => ({ ...createBoxItem("text", box, content), id: "text", fontSize: 36 }) as BoxItem;
  const note = item("sticky", "note", 800, 100, 160, 160);
  const store = item("rect", "store", 780, -315, 158, 165);
  const title = b(0, -150, 1200, 50);
  const distant = item("rect", "distant", 1540, 150, 180, 90);
  const route = (content: string): Point[] => connectorGeometry("rounded", note, store, [text(content, title), note, store, distant]).points;

  it("lets connectors through the empty part of a wide text box", () => {
    const points = route("Welcome to Tafel");
    expect(points[0]).toEqual({ x: 880, y: 100 });
    expect(points.at(-1)).toEqual({ x: 859, y: -150 });
    expect(points.length).toBe(4);
  });

  it("still goes around the words, at whichever side they start", () => {
    for (const content of ["Welcome to Tafel, the whiteboard for ideas, planning and workshops", "ברוכים הבאים ללוח הזה"]) {
      expect(segments(route(content)).some((s) => crosses(s, b(850, -150, 350, 50)))).toBe(false);
    }
  });
});
