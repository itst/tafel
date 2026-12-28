import { describe, expect, it } from "vitest";
import { createBoxItem, type Item } from "../board/model";
import { MAX_WRITING_MS, activePhase, isHolding, notesToSpread, parseWriting } from "./writing";

const phase = { id: "p", startedAt: 1_000 };

describe("isHolding", () => {
  it("holds a guided person during a phase, and nobody else", () => {
    expect(isHolding(phase, true, 2_000)).toBe(true);
    expect(isHolding(phase, false, 2_000)).toBe(false);
    expect(isHolding(undefined, true, 2_000)).toBe(false);
  });

  it("stops holding after 99 minutes whatever the board says", () => {
    expect(isHolding(phase, true, 1_000 + MAX_WRITING_MS - 1)).toBe(true);
    expect(isHolding(phase, true, 1_000 + MAX_WRITING_MS)).toBe(false);
  });

  it("holds through a phase whose start lies a little ahead on this clock, but not one from a clock far off", () => {
    expect(isHolding({ id: "p", startedAt: 5_000 }, true, 2_000)).toBe(true);
    expect(isHolding({ id: "p", startedAt: 2_000 + MAX_WRITING_MS }, true, 2_000)).toBe(false);
    expect(activePhase({ id: "p", startedAt: 2_000 + MAX_WRITING_MS }, 2_000)).toBeUndefined();
  });
});

describe("parseWriting", () => {
  it("reads a phase with a wrong type as none", () => {
    expect(parseWriting({ id: "p", startedAt: "now" })).toBeUndefined();
    expect(parseWriting({ id: 7, startedAt: 1 })).toBeUndefined();
    expect(parseWriting({ id: "p", startedAt: Number.NaN })).toBeUndefined();
    expect(parseWriting(null)).toBeUndefined();
    expect(parseWriting("p")).toBeUndefined();
  });

  it("keeps the frame only when it is an item id", () => {
    expect(parseWriting({ id: "p", startedAt: 1, frame: "f1" })).toEqual({ id: "p", startedAt: 1, frame: "f1" });
    expect(parseWriting({ id: "p", startedAt: 1, frame: 5 })).toEqual({ id: "p", startedAt: 1 });
  });
});

describe("activePhase", () => {
  it("is the phase until 99 minutes after its start", () => {
    expect(activePhase(phase, 2_000)).toBe(phase);
    expect(activePhase(phase, 1_000 + MAX_WRITING_MS)).toBeUndefined();
    expect(activePhase(undefined, 2_000)).toBeUndefined();
  });
});

describe("notesToSpread", () => {
  const frame = createBoxItem("frame", { x: 0, y: 0, w: 600, h: 400 }, "Ideas");
  const inside = createBoxItem("sticky", { x: 20, y: 20, w: 100, h: 100 }, "in");
  const locked: Item = { ...createBoxItem("sticky", { x: 20, y: 20, w: 100, h: 100 }, "locked"), locked: true };
  const text = createBoxItem("text", { x: 20, y: 20, w: 100, h: 40 }, "label");
  const outside = createBoxItem("sticky", { x: 900, y: 20, w: 100, h: 100 }, "out");

  it("takes a note that pokes out of the frame but has its middle in it", () => {
    const poking = createBoxItem("sticky", { x: 540, y: 340, w: 100, h: 100 }, "edge");
    const beyond = createBoxItem("sticky", { x: 560, y: 20, w: 100, h: 100 }, "beyond");
    expect(notesToSpread([frame, poking, beyond], frame.id)).toEqual(new Set([poking.id]));
  });

  it("takes the unlocked sticky notes in the frame", () => {
    expect(notesToSpread([frame, inside, locked, text, outside], frame.id)).toEqual(new Set([inside.id]));
  });

  it("takes every unlocked sticky note without a frame, and none for a frame that is gone", () => {
    expect(notesToSpread([frame, inside, locked, outside], undefined)).toEqual(new Set([inside.id, outside.id]));
    expect(notesToSpread([inside], "gone")).toEqual(new Set());
  });
});
