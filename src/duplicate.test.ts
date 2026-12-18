import { describe, expect, it } from "vitest";
import { duplicateItems, stickyCounts } from "./duplicate";
import { createBoxItem, createConnector, type FrameItem, type Item } from "./model";

const NONE: ReadonlySet<string> = new Set();
const box = { x: 0, y: 0, w: 100, h: 100 };

function board() {
  const frame = createBoxItem("frame", { x: 0, y: 0, w: 1000, h: 1000 });
  const prepared = { ...createBoxItem("sticky", box, "Prepared"), locked: true as const };
  const note = createBoxItem("sticky", box, "Last group's idea");
  const shape = createBoxItem("rect", box, "Step");
  const text = createBoxItem("text", box, "Title");
  const noteToShape = createConnector(note.id, shape.id);
  const preparedToShape = createConnector(prepared.id, shape.id);
  const shapeToText = createConnector(shape.id, text.id);
  const items: Item[] = [frame, prepared, note, shape, text, noteToShape, preparedToShape, shapeToText];
  return { items, frame, prepared, note, shape, text, noteToShape, preparedToShape, shapeToText };
}

describe("stickyCounts", () => {
  it("counts sticky notes and the locked ones among them, leaving out what is concealed", () => {
    const { items, note } = board();
    expect(stickyCounts(items, NONE)).toEqual({ all: 2, locked: 1 });
    expect(stickyCounts(items, new Set([note.id]))).toEqual({ all: 1, locked: 1 });
    expect(stickyCounts([createBoxItem("rect", box)], NONE)).toEqual({ all: 0, locked: 0 });
  });
});

describe("duplicateItems", () => {
  it("keeps everything, in order and with the same ids", () => {
    const { items } = board();
    expect(duplicateItems(items, "all", NONE)).toEqual(items);
  });

  it("keeps the order people gave the frames", () => {
    const { frame } = board();
    const sorted = { ...(frame as FrameItem), order: 3 };
    expect(duplicateItems([sorted], "none", NONE)).toEqual([sorted]);
  });

  it("leaves out every sticky note and the arrows that lose an end, but keeps text, shapes and frames", () => {
    const { items, frame, shape, text, shapeToText } = board();
    expect(duplicateItems(items, "none", NONE)).toEqual([frame, shape, text, shapeToText]);
  });

  it("can keep the locked sticky notes with their arrows", () => {
    const { items, frame, prepared, shape, text, preparedToShape, shapeToText } = board();
    expect(duplicateItems(items, "locked", NONE)).toEqual([frame, prepared, shape, text, preparedToShape, shapeToText]);
  });

  it("leaves out what is concealed, and arrows to it", () => {
    const { items, frame, prepared, note, text, noteToShape, shape } = board();
    expect(duplicateItems(items, "all", new Set([shape.id]))).toEqual([frame, prepared, note, text]);
    expect(duplicateItems(items, "all", new Set([noteToShape.id])).map((item) => item.id)).not.toContain(noteToShape.id);
  });
});
