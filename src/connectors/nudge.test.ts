import { describe, expect, it } from "vitest";
import { createBoxItem, createConnector, intersects, type Box, type BoxItem, type ConnectorRoute, type Item, type Point } from "../board/model";
import { nudgeLines, NudgedLines, type NudgeLine } from "./nudge";
import { connectorGeometry, LANE_GAP, TIGHT_PADDING } from "./route";

const box = (id: string, x: number, y: number, w = 100, h = 60, kind: "rect" | "diamond" = "rect"): BoxItem => ({ ...createBoxItem(kind, { x, y, w, h }), id });
const line = (items: Item[], id: string, from: string, to: string, route: ConnectorRoute = "angled"): NudgeLine => {
  const [a, b] = [from, to].map((end) => items.find((item) => item.id === end) as BoxItem);
  const { points, area } = connectorGeometry(route, a, b, items);
  return { id, points, from: a, to: b, ends: "end", routed: area !== undefined };
};
const segments = (points: Point[]): [Point, Point][] => points.slice(1).map((q, i) => [points[i], q]);

/** Length along which two orthogonal lines run less than `distance` apart. */
function shared(a: Point[], b: Point[], distance = 3): number {
  let sum = 0;
  for (const [p, q] of segments(a)) {
    for (const [r, s] of segments(b)) {
      for (const [along, across] of [["x", "y"], ["y", "x"]] as const) {
        if (Math.abs(p[across] - q[across]) > 0.01 || Math.abs(r[across] - s[across]) > 0.01) continue;
        if (Math.abs(p[across] - r[across]) >= distance) continue;
        sum += Math.max(0, Math.min(Math.max(p[along], q[along]), Math.max(r[along], s[along])) - Math.max(Math.min(p[along], q[along]), Math.min(r[along], s[along])));
      }
    }
  }
  return sum;
}

function crossings(a: Point[], b: Point[]): number {
  let count = 0;
  for (const [p, q] of segments(a)) {
    for (const [r, s] of segments(b)) {
      const side = (o: Point, d: Point, t: Point): number => Math.sign((d.x - o.x) * (t.y - o.y) - (d.y - o.y) * (t.x - o.x));
      if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) count++;
    }
  }
  return count;
}

describe("nudgeLines", () => {
  it("returns the same points for lines that share nothing", () => {
    const items = [box("a", 0, 0), box("b", 300, 0), box("c", 0, 300), box("d", 300, 300)];
    const lines = [line(items, "1", "a", "b"), line(items, "2", "c", "d")];
    const result = nudgeLines(lines, items);
    expect(result[0]).toBe(lines[0].points);
    expect(result[1]).toBe(lines[1].points);
  });

  it("separates connectors leaving the same side, without crossing them", () => {
    const items = [box("a", 0, 200), box("up", 400, 0), box("down", 400, 400)];
    const lines = [line(items, "1", "a", "down"), line(items, "2", "a", "up")];
    expect(shared(lines[0].points, lines[1].points)).toBeGreaterThan(50);
    const [down, up] = nudgeLines(lines, items);
    expect(shared(down, up, LANE_GAP - 0.1)).toBeLessThan(1);
    expect(crossings(down, up)).toBe(0);
    expect(down[0].y - up[0].y).toBeCloseTo(LANE_GAP);
    expect(down[0].x).toBe(100);
  });

  it("separates straight connectors running along each other", () => {
    const items = [box("a", 0, 0), box("b", 300, 0), box("c", 600, 0)];
    const lines = [line(items, "1", "a", "c", "straight"), line(items, "2", "b", "c", "straight")];
    const [long, short] = nudgeLines(lines, items);
    expect(Math.abs(long[0].y - short[0].y)).toBeCloseTo(LANE_GAP);
    expect(long[0].y).toBe(long[1].y);
  });

  it("goes closer together where the side of an item is short", () => {
    const items = [box("a", 0, 200, 100, 24), box("b", 400, 0), box("c", 400, 182), box("d", 400, 400)];
    const paths = { b: [[100, 212], [250, 212], [250, 30], [400, 30]], c: [[100, 212], [400, 212]], d: [[100, 212], [250, 212], [250, 430], [400, 430]] };
    const lines = Object.entries(paths).map(([to, path], i) => ({ ...line(items, String(i), "a", to), points: path.map(([x, y]) => ({ x, y })) }));
    const result = nudgeLines(lines, items);
    expect(result.map((points) => points[0].y)).toEqual([...result.map((points) => points[0].y)].sort((a, b) => a - b));
    const ys = result.map((points) => points[0].y).sort((a, b) => a - b);
    expect(ys[0]).toBeGreaterThanOrEqual(206);
    expect(ys[2]).toBeLessThanOrEqual(218);
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(4);
  });

  it("ends on the outline of a shape", () => {
    const items = [box("a", 0, 180, 100, 100, "diamond"), box("up", 400, 0), box("down", 400, 400)];
    for (const points of nudgeLines([line(items, "1", "a", "down"), line(items, "2", "a", "up")], items)) {
      expect(points[0].x - 50 + Math.abs(points[0].y - 230)).toBeCloseTo(50);
      expect(points[0].y).not.toBe(230);
    }
  });

  it("does not depend on the order of the lines", () => {
    const items = [box("a", 0, 200), box("b", 400, 0), box("c", 400, 200), box("d", 400, 400)];
    const lines = ["b", "c", "d"].map((to, i) => line(items, String(i), "a", to));
    expect(nudgeLines([...lines].reverse(), items).reverse()).toEqual(nudgeLines(lines, items));
  });
});

describe("nudgeLines on generated layouts", () => {
  let state = 3;
  const random = (): number => (state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const pick = (n: number): number => Math.floor(random() * n);
  const layouts = Array.from({ length: 250 }, () => {
    const cells = Array.from({ length: 16 }, (_, i) => i).filter(() => random() < 0.6);
    const items: Item[] = cells.map((cell) => box(`b${cell}`, (cell % 4) * 220 + pick(3) * 10, Math.floor(cell / 4) * 160 + pick(3) * 10, 100 + pick(3) * 20, 60));
    const lines: NudgeLine[] = [];
    for (let i = 0; i < 6 && items.length > 2; i++) {
      const from = items[pick(items.length)].id;
      const to = items[pick(items.length)].id;
      if (from !== to && !lines.some((l) => [l.from.id, l.to.id].sort().join() === [from, to].sort().join())) lines.push(line(items, createConnector(from, to).id, from, to));
    }
    return { items, lines, nudged: nudgeLines(lines, items) };
  });
  const pairs = <T,>(list: T[]): [T, T][] => list.flatMap((a, i) => list.slice(i + 1).map((b): [T, T] => [a, b]));
  const inner = ({ x, y, w, h }: Box, by: number): Box => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });

  it("keeps lines orthogonal, in their number of points and attached to the same sides", () => {
    for (const { lines, nudged } of layouts) {
      lines.forEach(({ points, from, to }, i) => {
        expect(nudged[i]).toHaveLength(points.length);
        for (const [[p, q], [r, s]] of segments(points).map((segment, k) => [segment, segments(nudged[i])[k]])) {
          expect(Math.sign(q.x - p.x)).toBe(Math.sign(s.x - r.x));
          expect(Math.sign(q.y - p.y)).toBe(Math.sign(s.y - r.y));
        }
        for (const [end, before, item] of [[nudged[i][0], points[0], from], [nudged[i].at(-1)!, points.at(-1)!, to]] as const) {
          expect(end.x === before.x || end.y === before.y).toBe(true);
          expect(end.x >= item.x && end.x <= item.x + item.w && end.y >= item.y && end.y <= item.y + item.h).toBe(true);
        }
      });
    }
  });

  it("keeps lines clear of items they were clear of", () => {
    for (const { items, lines, nudged } of layouts) {
      lines.forEach(({ points, from, to }, i) => {
        const hits = (path: Point[], obstacle: Box): boolean =>
          segments(path).some(([p, q]) => intersects({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w: Math.abs(p.x - q.x) + 0.001, h: Math.abs(p.y - q.y) + 0.001 }, obstacle));
        for (const item of items as BoxItem[]) {
          const around = inner(item, item.id === from.id || item.id === to.id ? -0.01 : TIGHT_PADDING - 0.01);
          if (!hits(points, around)) expect(hits(nudged[i], around)).toBe(false);
        }
      });
    }
  });

  it("removes nearly all sharing", () => {
    const total = (measure: (a: Point[], b: Point[]) => number, of: (layout: (typeof layouts)[number]) => Point[][]): number =>
      layouts.reduce((sum, layout) => sum + pairs(of(layout)).reduce((n, [a, b]) => n + measure(a, b), 0), 0);
    const before = total(shared, ({ lines }) => lines.map(({ points }) => points));
    const after = total(shared, ({ nudged }) => nudged);
    expect(before).toBeGreaterThan(10_000);
    expect(after / before).toBeLessThan(0.03);
  });
});

describe("NudgedLines", () => {
  const all = (items: Item[]): NudgeLine[] => [line(items, "1", "a", "down"), line(items, "2", "a", "up"), line(items, "3", "far", "farDown"), line(items, "4", "far", "farUp")];
  const board = (): BoxItem[] => [box("a", 0, 200), box("up", 400, 0), box("down", 400, 400), box("far", 3000, 200), box("farUp", 3400, 0), box("farDown", 3400, 400)];

  it("leaves lines alone that a change does not reach", () => {
    const others = Array.from({ length: 6 }, (_, i) => [box(`from${i}`, 6000, i * 200), box(`to${i}`, 6400, i * 200)]);
    const items = [...board(), ...others.flat()];
    const lines = [...all(items), ...others.map(([from, to], i) => line(items, `other${i}`, from.id, to.id))];
    const nudged = new NudgedLines();
    const before = nudged.update(lines, items, []);
    expect(before[2]).not.toBe(lines[2].points);
    const movedItems = items.map((item) => (item.id === "up" ? { ...item, x: 420 } : item));
    const next = [...all(movedItems).slice(0, 2), ...lines.slice(2)];
    const after = nudged.update(next, movedItems, [items[1], movedItems[1]]);
    expect(after).toEqual(nudgeLines(next, movedItems));
    expect(after[2]).toBe(before[2]);
    expect(after[3]).toBe(before[3]);
  });

  it("gives a line its own path back once the one it ran along is gone", () => {
    const items = board();
    const lines = all(items);
    const nudged = new NudgedLines();
    nudged.update(lines, items, []);
    expect(nudged.update([lines[0], lines[2], lines[3]], items, [])[0]).toEqual(lines[0].points);
  });

  it("follows any run of changes like a calculation from scratch", () => {
    let state = 11;
    const random = (): number => (state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const pick = (n: number): number => Math.floor(random() * n);
    let separated = 0;
    for (let round = 0; round < 60; round++) {
      let items = Array.from({ length: 24 }, (_, i) => box(`b${i}`, (i % 6) * 200 + pick(3) * 10, Math.floor(i / 6) * 140 + pick(3) * 10, 100 + pick(3) * 20, 60));
      let ends = Array.from({ length: 16 }, (_, i) => [`c${i}`, `b${pick(24)}`, `b${pick(24)}`]).filter(([, from, to]) => from !== to);
      let lines: NudgeLine[] = [];
      const nudged = new NudgedLines();
      let changed: Box[] = [];
      for (let step = 0; step < 12; step++) {
        const known = new Map(lines.map((old) => [old.id, old]));
        lines = ends.map(([id, from, to]) => {
          const [old, fresh] = [known.get(id), line(items, id, from, to)];
          return old && old.from === fresh.from && old.to === fresh.to && old.routed === fresh.routed && JSON.stringify(old.points) === JSON.stringify(fresh.points) ? old : fresh;
        });
        const result = nudged.update(lines, items, changed);
        expect(result).toEqual(nudgeLines(lines, items));
        separated += result.filter((points, i) => points !== lines[i].points).length;
        changed = [];
        const what = random();
        if (what < 0.7) {
          const at = pick(24);
          const moved = { ...items[at], x: items[at].x + pick(9) * 10 - 40, y: items[at].y + pick(9) * 10 - 40 };
          changed = [items[at], moved];
          items = items.map((item, i) => (i === at ? moved : item));
        } else if (what < 0.85) ends = ends.filter((_, i) => i !== pick(ends.length));
        else ends = [...ends, [`n${step}`, `b${pick(12)}`, `b${12 + pick(12)}`]];
      }
    }
    expect(separated).toBeGreaterThan(1000);
  }, 30_000);
});
