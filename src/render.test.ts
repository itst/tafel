import { describe, expect, it } from "vitest";
import { inkViewport } from "./render";

describe("inkViewport", () => {
  it("maps the view box onto the item", () => {
    expect(inkViewport({ w: 100, h: 50, vw: 200, vh: 100 })).toEqual({ x: 0, y: 0, width: 100, height: 50, viewBox: "0 0 200 100" });
  });

  it("draws an axis without extent 1:1 in a 1 px band, so a perfectly straight stroke stays visible", () => {
    expect(inkViewport({ w: 860, h: 0, vw: 860, vh: 0 })).toEqual({ x: 0, y: -0.5, width: 860, height: 1, viewBox: "0 -0.5 860 1" });
  });
});
