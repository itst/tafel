import { describe, expect, it } from "vitest";
import { badgeTransform, voteBadges } from "./boardMarks";
import { inkViewport } from "./itemDrawing";
import { createBoxItem } from "../board/model";
import type { VoteResult } from "../session/voting";

describe("inkViewport", () => {
  it("maps the view box onto the item", () => {
    expect(inkViewport({ w: 100, h: 50, vw: 200, vh: 100 })).toEqual({ x: 0, y: 0, width: 100, height: 50, viewBox: "0 0 200 100" });
  });

  it("draws an axis without extent 1:1 in a 1 px band, so a perfectly straight stroke stays visible", () => {
    expect(inkViewport({ w: 860, h: 0, vw: 860, vh: 0 })).toEqual({ x: 0, y: -0.5, width: 860, height: 1, viewBox: "0 -0.5 860 1" });
  });
});

describe("voteBadges", () => {
  const note = createBoxItem("sticky", { x: 10, y: 20, w: 100, h: 80 });
  const other = createBoxItem("sticky", { x: 300, y: 40, w: 50, h: 50 });
  const result = (totals: Record<string, number>): VoteResult => ({ round: "r", endedAt: 1, totals });

  it("anchors one badge at the top-right corner of each item with a total, ignoring deleted items", () => {
    expect(voteBadges([note, other], result({ [note.id]: 3, gone: 5 }))).toEqual([{ id: note.id, x: 110, y: 20, text: "3" }]);
  });

  it("shows no badge for a zero or missing total", () => {
    expect(voteBadges([note, other], result({ [note.id]: 0 }))).toEqual([]);
  });

  it("reads only own properties of the totals", () => {
    const constructorNote = { ...note, id: "constructor" };
    expect(voteBadges([constructorNote], result({}))).toEqual([]);
    expect(voteBadges([constructorNote], result(Object.defineProperty({}, "constructor", { value: 2, enumerable: true })))).toHaveLength(1);
  });
});

describe("badgeTransform", () => {
  const badge = { id: "a", x: 110, y: 20, text: "3" };
  it("keeps screen size at the live zoom and board size at zoom 1", () => {
    expect(badgeTransform(badge, 0.1)).toBe("translate(110 20) scale(10)");
    expect(badgeTransform(badge, 1)).toBe("translate(110 20) scale(1)");
  });
});
