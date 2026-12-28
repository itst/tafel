import { describe, expect, it } from "vitest";
import { createBoxItem, createConnector, type Item } from "../board/model";
import { concealedIds, hiddenFrameIds } from "./reveal";

const frame = createBoxItem("frame", { x: 0, y: 0, w: 600, h: 400 }, "Step 2");
const inside = createBoxItem("sticky", { x: 20, y: 20, w: 100, h: 100 }, "in");
const lockedInside: Item = { ...createBoxItem("sticky", { x: 200, y: 20, w: 100, h: 100 }, "locked"), locked: true };
const nested = createBoxItem("frame", { x: 300, y: 200, w: 200, h: 150 }, "Nested");
const outside = createBoxItem("sticky", { x: 800, y: 20, w: 100, h: 100 }, "out");
const straddling = createBoxItem("sticky", { x: 550, y: 20, w: 100, h: 100 }, "half");
const link = createConnector(inside.id, outside.id);
const outsideLink = createConnector(outside.id, straddling.id);

describe("concealedIds", () => {
  it("conceals what is fully inside a hidden frame, and connectors ending there", () => {
    expect(concealedIds([frame, inside, outside, link], new Set([frame.id]))).toEqual(new Set([inside.id, link.id]));
  });

  it("conceals locked items and nested frames too, but not what only overlaps the frame", () => {
    const items = [frame, lockedInside, nested, straddling, outside, outsideLink];
    expect(concealedIds(items, new Set([frame.id]))).toEqual(new Set([lockedInside.id, nested.id]));
  });

  it("conceals nothing for a hidden frame that no longer exists", () => {
    expect(concealedIds([inside, outside], new Set(["gone"]))).toEqual(new Set());
  });

  it("conceals nothing when no frame is hidden", () => {
    expect(concealedIds([frame, inside], new Set())).toEqual(new Set());
  });
});

describe("hiddenFrameIds", () => {
  it("keeps only ids of frames on the board", () => {
    expect(hiddenFrameIds([frame, inside], new Set([frame.id, inside.id, "gone"]))).toEqual(new Set([frame.id]));
  });
});
