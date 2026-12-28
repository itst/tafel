import { describe, expect, it } from "vitest";
import { createBoxItem } from "../board/model";
import { arrivalFrame, isGuided, startFrame } from "./session";

const frame = createBoxItem("frame", { x: 0, y: 0, w: 600, h: 400 }, "Step 1");
const sticky = createBoxItem("sticky", { x: 10, y: 10, w: 100, h: 100 }, "a");

describe("isGuided", () => {
  it("is guided only on a shared board without moderating", () => {
    expect(isGuided(true, false)).toBe(true);
    expect(isGuided(true, true)).toBe(false);
    expect(isGuided(false, false)).toBe(false);
  });
});

describe("startFrame", () => {
  it("finds the start frame, and nothing for a missing id or another kind of item", () => {
    expect(startFrame([frame, sticky], frame.id)).toBe(frame);
    expect(startFrame([frame, sticky], sticky.id)).toBeUndefined();
    expect(startFrame([frame], "gone")).toBeUndefined();
    expect(startFrame([frame], undefined)).toBeUndefined();
  });
});

describe("arrivalFrame", () => {
  const second = createBoxItem("frame", { x: 700, y: 0, w: 600, h: 400 }, "Step 2");

  it("is the frame a moderator chose", () => {
    expect(arrivalFrame([frame, second, sticky], second.id)).toBe(second);
  });

  it("is the board's first frame when none is chosen or the chosen one is gone", () => {
    expect(arrivalFrame([second, frame, sticky], undefined)).toBe(frame);
    expect(arrivalFrame([second, frame, sticky], "gone")).toBe(frame);
  });

  it("is nothing on a board without frames", () => {
    expect(arrivalFrame([sticky], undefined)).toBeUndefined();
  });
});
