import { describe, expect, it } from "vitest";
import { createBoxItem } from "./model";
import { outerBox, rotatePoint, withAngle } from "./rotation";

describe("outerBox", () => {
  const box = { x: 0, y: 0, w: 200, h: 100 };

  it("is the same object without an angle", () => {
    expect(outerBox(box)).toBe(box);
  });

  it("swaps the sides exactly at right angles, around the same middle", () => {
    expect(outerBox({ ...box, angle: 90 })).toEqual({ x: 50, y: -50, w: 100, h: 200 });
    expect(outerBox({ ...box, angle: 180 })).toEqual(box);
    expect(outerBox({ ...box, angle: 270 })).toEqual({ x: 50, y: -50, w: 100, h: 200 });
  });

  it("encloses the corners at any other angle", () => {
    const outer = outerBox({ ...box, angle: 45 });
    expect([outer.w, outer.h]).toEqual([expect.closeTo(212.13, 2), expect.closeTo(212.13, 2)]);
    expect([outer.x + outer.w / 2, outer.y + outer.h / 2]).toEqual([expect.closeTo(100), expect.closeTo(50)]);
  });
});

describe("rotatePoint", () => {
  it("turns clockwise on the screen, exactly at right angles", () => {
    expect(rotatePoint({ x: 1, y: 0 }, { x: 0, y: 0 }, 90)).toEqual({ x: 0, y: 1 });
    expect(rotatePoint({ x: 11, y: 10 }, { x: 10, y: 10 }, 180)).toEqual({ x: 9, y: 10 });
  });
});

describe("withAngle", () => {
  const note = createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 });

  it("keeps the same item when nothing changes, and stores 0–359 without 0", () => {
    expect(withAngle(note, 360)).toBe(note);
    expect(withAngle(note, -45).angle).toBe(315);
    const turned = withAngle(note, 45);
    expect(withAngle(turned, 405)).toBe(turned);
    expect("angle" in withAngle(turned, 0)).toBe(false);
  });

  it("leaves frames straight", () => {
    const frame = createBoxItem("frame", { x: 0, y: 0, w: 100, h: 100 });
    expect(withAngle(frame, 45)).toBe(frame);
  });
});
