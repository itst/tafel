import { describe, expect, it } from "vitest";
import { createBoxItem, createConnector, intersects, textOf, type BoxItem, type Item, type Run } from "./model";
import { linesOfRuns, splitNote, splittable, type SplittableItem } from "./splitNote";

const sticky = (text: string, x = 0, y = 0): SplittableItem => createBoxItem("sticky", { x, y, w: 160, h: 160 }, text) as SplittableItem;
const lines = (text: string): string[] => linesOfRuns([{ insert: text }]).map((runs) => runs.map((run) => run.insert).join(""));
const split = (items: Item[], note: SplittableItem) => {
  const { items: next, notes } = splitNote(items, note);
  return { next, notes: next.filter((item): item is BoxItem => notes.has(item.id)) };
};

describe("linesOfRuns", () => {
  it("drops list marks and empty lines, and keeps everything else", () => {
    expect(lines("- one\n* two\n\n  • three \n– four\n1. five\n2) six\n[ ] seven\n- [x] eight\n   ")).toEqual(["one", "two", "three", "four", "five", "six", "seven", "eight"]);
  });

  it("leaves what only looks like a list mark", () => {
    expect(lines("-5 degrees\n1.5 hours\n*\n2024")).toEqual(["-5 degrees", "1.5 hours", "*", "2024"]);
  });

  it("keeps the formats, also across lines", () => {
    const runs: Run[] = [{ insert: "- a " }, { insert: "b\n- c", attributes: { bold: true } }, { insert: " d" }];
    expect(linesOfRuns(runs)).toEqual([
      [{ insert: "a " }, { insert: "b", attributes: { bold: true } }],
      [{ insert: "c", attributes: { bold: true } }, { insert: " d" }],
    ]);
  });
});

describe("splittable", () => {
  const list = sticky("a\nb\nc");
  const other = sticky("x\ny\nz");

  it("is one unlocked note or text with three lines or more", () => {
    const text = createBoxItem("text", { x: 0, y: 0, w: 100, h: 100 }, "a\nb\nc");
    expect(splittable([list, other], new Set([list.id]))).toBe(list);
    expect(splittable([text], new Set([text.id]))).toBe(text);
  });

  it("is nothing else", () => {
    const short = sticky("a\n\nb");
    const locked = { ...list, locked: true as const };
    const shape = createBoxItem("rect", { x: 0, y: 0, w: 100, h: 100 }, "a\nb\nc");
    for (const item of [short, locked, shape]) expect(splittable([item], new Set([item.id]))).toBeUndefined();
    expect(splittable([list, other], new Set([list.id, other.id]))).toBeUndefined();
    expect(splittable([list], new Set())).toBeUndefined();
  });
});

describe("splitNote", () => {
  const list = (count: number): string => Array.from({ length: count }, (_, i) => `- Idea ${i + 1}`).join("\n");

  it("makes one note of every line, in order and with the look of the original", () => {
    const note = { ...sticky(list(5)), color: "#ffcdd2", fontSize: 30 } as SplittableItem;
    const { next, notes } = split([note], note);
    expect(notes.map(textOf)).toEqual(["Idea 1", "Idea 2", "Idea 3", "Idea 4", "Idea 5"]);
    expect(notes.every((item) => item.kind === "sticky" && item.color === "#ffcdd2" && item.fontSize === 30)).toBe(true);
    expect(next).toHaveLength(5);
  });

  it("starts where the original was when there is room", () => {
    const note = sticky(list(4), 300, 200);
    expect(split([note], note).notes[0]).toMatchObject({ x: 300, y: 200 });
  });

  it("covers nothing outside a frame", () => {
    const note = sticky(list(9), 0, 0);
    const around = [sticky("right", 200, 0), sticky("below", 0, 300), createBoxItem("frame", { x: 600, y: 0, w: 900, h: 900 }, "Frame")];
    const { notes } = split([note, ...around], note);
    for (const item of notes) for (const other of around) expect(intersects(item, other)).toBe(false);
  });

  it("stays on a large shape the original lies on", () => {
    const area = createBoxItem("rect", { x: -100, y: -100, w: 2000, h: 2000 });
    const note = sticky(list(4));
    expect(split([area, note], note).notes[0]).toMatchObject({ x: 0, y: 0 });
  });

  it("fills the rows of its frame around what is there", () => {
    const frame = createBoxItem("frame", { x: 0, y: 0, w: 800, h: 800 }, "Frame");
    const heading = createBoxItem("text", { x: 20, y: 20, w: 700, h: 60 }, "Write here");
    const note = sticky(list(8), 300, 400);
    const { notes } = split([frame, heading, note], note);
    expect(notes).toHaveLength(8);
    for (const item of notes) {
      expect(intersects(item, heading)).toBe(false);
      expect(item.x >= 0 && item.x + item.w <= 800 && item.y >= 0 && item.y + item.h <= 800).toBe(true);
    }
  });

  it("keeps the arrows of the original, on the first note", () => {
    const note = sticky(list(3));
    const other = sticky("other", 900, 0);
    const arrow = { ...createConnector(other.id, note.id), label: "because" };
    const { next, notes } = split([note, other, arrow], note);
    expect(next.find(({ id }) => id === arrow.id)).toMatchObject({ from: other.id, to: notes[0].id, label: "because" });
  });
});
