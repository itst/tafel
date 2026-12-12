import { describe, expect, it } from "vitest";
import { trimIcon } from "./images";
import type { IconSource } from "./svgIcon";

describe("trimIcon", () => {
  const icon: IconSource = { path: "M0 0h9v9z", evenOddPath: "", color: "#1e88e5", viewBox: { x: 0, y: 0, w: 100, h: 100 } };

  it("shows only the drawn part of the view box", () => {
    expect(trimIcon(icon, { x: 10, y: 20, w: 30, h: 40 })).toEqual({
      ...{ path: "M0 0h9v9z", evenOddPath: "", color: "#1e88e5" },
      ...{ vx: 10, vy: 20, vw: 30, vh: 40 },
    });
  });

  it("cuts off what lies outside the view box", () => {
    expect(trimIcon(icon, { x: -50, y: -50, w: 200, h: 200 })).toMatchObject({ vx: 0, vy: 0, vw: 100, vh: 100 });
  });

  it("shows the whole drawing when there is no view box", () => {
    expect(trimIcon({ ...icon, viewBox: undefined }, { x: -50, y: 5, w: 200, h: 20 })).toMatchObject({ vx: -50, vy: 5, vw: 200, vh: 20 });
  });

  it("gives up on drawings that show nothing or exceed what a board can hold", () => {
    expect(trimIcon(icon, { x: 10, y: 10, w: 0, h: 40 })).toBeUndefined();
    expect(trimIcon(icon, { x: 10, y: 10, w: 40, h: 0 })).toBeUndefined();
    expect(trimIcon({ ...icon, viewBox: undefined }, { x: 0, y: 0, w: 1e9, h: 40 })).toBeUndefined();
    expect(trimIcon(icon, { x: 200, y: 10, w: 40, h: 40 })).toBeUndefined();
  });
});
