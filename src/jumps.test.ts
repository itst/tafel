import { describe, expect, it } from "vitest";
import { JUMP_RADIUS as R, lineJumps, type Line } from "./jumps";
import { pathData } from "./route";

const line = (...coordinates: [number, number][]): Line => ({ points: coordinates.map(([x, y]) => ({ x, y })), rounded: false, ends: "end" });
const across = line([0, 100], [200, 100]);
const down = line([100, 0], [100, 200]);

describe("lineJumps", () => {
  it("lets the upper of two crossing lines jump, centred on the crossing", () => {
    expect(lineJumps([down, across])).toEqual([[], [{ segment: 0, from: 100 - R, to: 100 + R }]]);
    expect(lineJumps([across, down])).toEqual([[], [{ segment: 0, from: 100 - R, to: 100 + R }]]);
  });

  it("finds crossings on every segment of a bent line", () => {
    const bent = line([50, 0], [50, 150], [150, 150], [150, 0]);
    expect(lineJumps([across, bent])[1].map((jump) => jump.segment)).toEqual([0, 2]);
  });

  it("ignores lines that only touch, run along each other or cross at a flat angle", () => {
    expect(lineJumps([across, line([100, 100], [100, 200])])).toEqual([[], []]);
    expect(lineJumps([across, line([50, 0], [50, 100], [150, 100], [150, 200])])).toEqual([[], []]);
    expect(lineJumps([across, line([20, 100], [180, 100])])).toEqual([[], []]);
    expect(lineJumps([across, line([0, 95], [200, 105])])).toEqual([[], []]);
  });

  it("lets the lower line jump where the upper has no room beside its arrowhead or a rounded corner", () => {
    const jump = { segment: 0, from: 100 - R, to: 100 + R };
    expect(lineJumps([across, line([100, 0], [100, 112])])).toEqual([[jump], []]);
    expect(lineJumps([across, { ...line([100, 0], [100, 115], [300, 115]), rounded: true }])).toEqual([[jump], []]);
  });

  it("draws no jump where neither line has room", () => {
    expect(lineJumps([line([0, 100], [110, 100]), line([100, 0], [100, 110])])).toEqual([[], []]);
  });

  it("joins jumps that would touch and keeps others apart", () => {
    const lines = [down, line([108, 0], [108, 200]), line([150, 0], [150, 200]), across];
    expect(lineJumps(lines)[3]).toEqual([
      { segment: 0, from: 100 - R, to: 108 + R },
      { segment: 0, from: 150 - R, to: 150 + R },
    ]);
  });

  it("joins jumps over neighbouring parallel connectors, which are 16 px apart", () => {
    expect(lineJumps([down, line([116, 0], [116, 200]), across])[2]).toEqual([{ segment: 0, from: 100 - R, to: expect.closeTo(116 + R) }]);
  });

  it("finds the same crossings as comparing every pair of segments", () => {
    let state = 11;
    const random = (): number => (state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296;
    const lines = Array.from({ length: 60 }, () => line([random() * 2000, random() * 2000], [random() * 2000, random() * 2000]));
    const total = lineJumps(lines).flat().length;
    const pairs = lines.flatMap((a, i) => lines.slice(i + 1).map((b) => lineJumps([a, b]).flat().length)).reduce((sum, n) => sum + n, 0);
    const wide = lineJumps(lines).flat().filter((jump) => jump.to - jump.from > 2 * R + 0.01).length;
    expect(pairs).toBeGreaterThan(200);
    expect(total).toBeLessThanOrEqual(pairs);
    expect(total + wide * 4).toBeGreaterThanOrEqual(pairs);
  });
});

describe("pathData with jumps", () => {
  it("draws an arc upwards, whichever way the line runs", () => {
    const jump = [{ segment: 0, from: 94, to: 106 }];
    expect(pathData(across.points, "straight", jump)).toBe("M0 100L94 100A6 6 0 0 1 100 94A6 6 0 0 1 106 100L200 100");
    expect(pathData([...across.points].reverse(), "straight", jump)).toBe("M200 100L106 100A6 6 0 0 0 100 94A6 6 0 0 0 94 100L0 100");
  });

  it("draws an arc to the right on a vertical line and a flat top on a wide jump", () => {
    expect(pathData(down.points, "angled", [{ segment: 0, from: 94, to: 126 }])).toBe(
      "M100 0L100 94A6 6 0 0 1 106 100L106 120A6 6 0 0 1 100 126L100 200",
    );
  });

  it("keeps rounded corners", () => {
    const bent = line([0, 0], [100, 0], [100, 100]).points;
    expect(pathData(bent, "rounded", [{ segment: 0, from: 44, to: 56 }])).toBe(
      "M0 0L44 0A6 6 0 0 1 50 -6A6 6 0 0 1 56 0L88 0Q100 0 100 12L100 100",
    );
  });
});
