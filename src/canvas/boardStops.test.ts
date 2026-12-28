import { describe, expect, it } from "vitest";
import { boardStops, describeStop, firstStop, nextStop } from "./boardStops";
import { createBoxItem, createConnector, type Box, type FrameItem, type Item } from "../board/model";

const NONE: ReadonlySet<string> = new Set();
const note = (id: string, x: number, y: number, more: object = {}): Item => ({ ...createBoxItem("sticky", { x, y, w: 100, h: 100 }, id), id, ...more });
const frame = (id: string, box: Box, more: object = {}): FrameItem => ({ ...(createBoxItem("frame", box, id) as FrameItem), id, ...more });
const arrow = (id: string, from: string, to: string, more: object = {}): Item => ({ ...createConnector(from, to), id, ...more });
const ids = (items: Item[], unseen = NONE): string[] => boardStops(items, unseen).map((stop) => stop.items.map((item) => item.id).join("+"));

describe("boardStops", () => {
  it("goes through what lies outside frames, then frame by frame, each in reading order", () => {
    const items = [
      note("b2", 1200, 300),
      note("a2", 300, 110),
      note("a1", 100, 120),
      note("b1", 1100, 100),
      frame("B", { x: 1000, y: 0, w: 900, h: 600 }),
      frame("A", { x: 0, y: 0, w: 900, h: 600 }),
      note("title", 0, -400),
    ];
    expect(ids(items)).toEqual(["title", "A", "a1", "a2", "B", "b1", "b2"]);
  });

  it("follows the order people gave the frames", () => {
    const items = [frame("A", { x: 0, y: 0, w: 400, h: 400 }, { order: 1 }), frame("B", { x: 500, y: 0, w: 400, h: 400 }, { order: 0 }), note("a", 100, 100), note("b", 600, 100)];
    expect(ids(items)).toEqual(["B", "b", "A", "a"]);
  });

  it("counts a note to the innermost frame that holds its middle", () => {
    const items = [note("n", 350, 150), frame("outer", { x: 0, y: 0, w: 900, h: 900 }), frame("inner", { x: 100, y: 100, w: 320, h: 300 })];
    expect(ids(items)).toEqual(["outer", "inner", "n"]);
  });

  it("puts an arrow after the item it starts from, and one without that item last", () => {
    const items = [arrow("lost", "gone", "a"), arrow("ab", "a", "b"), note("a", 0, 0), note("b", 300, 0)];
    expect(ids(items)).toEqual(["a", "ab", "b", "lost"]);
  });

  it("takes a group as one, as a click does", () => {
    expect(ids([note("a", 0, 0, { group: "g" }), note("b", 200, 0), note("c", 400, 0, { group: "g" })])).toEqual(["a+c", "b"]);
  });

  it("leaves out what this person does not get to see", () => {
    expect(ids([note("a", 0, 0), note("secret", 200, 0), note("c", 400, 0)], new Set(["secret"]))).toEqual(["a", "c"]);
  });
});

describe("nextStop", () => {
  const stops = boardStops([note("a", 0, 0), note("b", 200, 0), note("c", 400, 0)], NONE);
  const next = (selected: string[], back: boolean) => nextStop(stops, new Set(selected), back)?.items[0].id;

  it("goes one on or back and ends at either end", () => {
    expect(next(["a"], false)).toBe("b");
    expect(next(["b"], true)).toBe("a");
    expect(next(["c"], false)).toBeUndefined();
    expect(next(["a"], true)).toBeUndefined();
  });

  it("goes from several to the first or the last of them", () => {
    expect(next(["b", "c"], false)).toBe("b");
    expect(next(["a", "b"], true)).toBe("b");
  });
});

describe("firstStop", () => {
  const stops = boardStops([frame("F", { x: 0, y: 0, w: 2000, h: 2000 }), note("a", 0, 100), note("b", 1000, 1000)], NONE);

  it("is the first wholly in view, so that the view stays where it is", () => {
    expect(firstStop(stops, { x: 900, y: 900, w: 400, h: 400 })?.items[0].id).toBe("b");
  });

  it("is the first of all when nothing is in view", () => {
    expect(firstStop(stops, { x: 9000, y: 0, w: 400, h: 400 })?.items[0].id).toBe("F");
    expect(firstStop([], { x: 0, y: 0, w: 400, h: 400 })).toBeUndefined();
  });
});

describe("describeStop", () => {
  const describeAll = (items: Item[], unseen = NONE): string[] => {
    const stops = boardStops(items, unseen);
    return stops.map((stop) => describeStop(stops, stop, items));
  };

  it("says kind, color, text, frame and place", () => {
    expect(describeAll([frame("Ideas", { x: 0, y: 0, w: 900, h: 600 }), note("Better\n onboarding", 100, 100, { locked: true })])).toEqual([
      "Frame, Ideas, 1 of 2",
      "Sticky note, Yellow, Better onboarding, in Ideas, locked, 2 of 2",
    ]);
  });

  it("says what an arrow joins", () => {
    const empty = note("b", 300, 0, { text: "" });
    expect(describeAll([note("a", 0, 0), empty, arrow("ab", "a", "b", { label: "leads to" })])[1]).toBe("Connector from “a” to “Sticky note”, leads to, 2 of 3");
  });

  it("says nothing of what an arrow joins when this person does not get to see it", () => {
    const items = [note("a", 0, 0), arrow("lost", "a", "gone")];
    expect(describeAll(items)[1]).toBe("Connector, 2 of 2");
  });

  it("reads out all texts of a group", () => {
    expect(describeAll([note("a", 0, 0, { group: "g" }), note("b", 200, 0, { group: "g" })])).toEqual(["Group of 2 items, a, b, 1 of 1"]);
  });

  it("leaves out a color without a name and shortens long texts", () => {
    const [said] = describeAll([note("x".repeat(1000), 0, 0, { color: "#123456" })]);
    expect(said).toMatch(/^Sticky note, x+…, 1 of 1$/);
    expect(said.length).toBeLessThan(350);
  });
});
