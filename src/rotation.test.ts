import { describe, expect, it } from "vitest";
import { createBoxItem } from "./model";
import { nextAngle, outerBox, parseAngle, rotatePoint, snapTurn, turnedAngle, turnTolerance, withAngle } from "./rotation";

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

describe("turning", () => {
  it("follows the pointer around the middle, from wherever it grabbed", () => {
    const middle = { x: 0, y: 0 };
    expect(turnedAngle(0, middle, { x: 0, y: -10 }, { x: 10, y: 0 })).toBeCloseTo(90);
    expect(turnedAngle(30, middle, { x: 3, y: -10 }, { x: 3, y: -10 })).toBeCloseTo(30);
  });

  it("snaps to 45° steps near them, more easily with a finger or pen", () => {
    const mouse = { even: false, free: false, tolerance: turnTolerance("mouse") };
    const touch = { ...mouse, tolerance: turnTolerance("touch") };
    expect(turnTolerance("pen")).toBe(turnTolerance("touch"));
    expect(snapTurn(42, mouse)).toEqual({ angle: 45, snapped: true });
    expect(snapTurn(41.4, mouse)).toEqual({ angle: 41, snapped: false });
    expect(snapTurn(41, touch)).toEqual({ angle: 45, snapped: true });
    expect(snapTurn(39.9, touch)).toEqual({ angle: 40, snapped: false });
    expect(snapTurn(358, mouse)).toEqual({ angle: 0, snapped: true });
    expect(snapTurn(-30, mouse)).toEqual({ angle: 330, snapped: false });
  });

  it("goes in 15° steps or freely on demand, the steps winning", () => {
    const mouse = { even: false, free: false, tolerance: 3 };
    expect(snapTurn(53, { ...mouse, even: true })).toEqual({ angle: 60, snapped: true });
    expect(snapTurn(53, { ...mouse, even: true, free: true })).toEqual({ angle: 60, snapped: true });
    expect(snapTurn(44, { ...mouse, free: true })).toEqual({ angle: 44, snapped: false });
    expect(snapTurn(359.7, { ...mouse, free: true })).toEqual({ angle: 0, snapped: false });
  });

  it("finds the next 45° step on either side", () => {
    expect([nextAngle(47, 1), nextAngle(47, -1), nextAngle(45, 1), nextAngle(0, -1), nextAngle(330, 1)]).toEqual([90, 45, 90, 315, 0]);
  });
});

describe("parseAngle", () => {
  it("reads degrees as people type them, as whole angles from 0 to 359", () => {
    const angles = { "47": 47, "47°": 47, " -45 ": 315, "\u221245": 315, "405": 45, "12.6": 13, "12,6 °": 13, "359.7": 0, "0": 0 };
    for (const [text, angle] of Object.entries(angles)) expect(parseAngle(text)).toBe(angle);
  });

  it("gives nothing for anything else", () => {
    for (const text of ["", "abc", "4 5", "1e3", "9".repeat(400), "°"]) expect(parseAngle(text)).toBeUndefined();
  });
});
