import { describe, expect, it } from "vitest";
import { bestFit, FIT_GAP, FIT_PADDING, fitArea, fitAreas, fitView, NO_INSETS, READABLE_ZOOM } from "./fit";

describe("arriving at a frame", () => {
  const wideFrame = { x: 100, y: 200, w: 1800, h: 300 };

  it("shows a frame too wide for a phone from its top left at a readable zoom", () => {
    const area = fitArea(375, 700, { top: 0, right: 0, bottom: 64, left: 70 });
    const view = fitView(wideFrame, area, READABLE_ZOOM, 1);
    expect(view.zoom).toBe(READABLE_ZOOM);
    expect(view.x).toBe(area.x - wideFrame.x * READABLE_ZOOM);
  });

  it("shows the whole frame where it fits at a readable zoom", () => {
    const area = fitArea(1600, 900, NO_INSETS);
    const view = fitView(wideFrame, area, READABLE_ZOOM, 1);
    expect(view.zoom).toBeGreaterThan(READABLE_ZOOM);
    expect(view.x + (wideFrame.x + wideFrame.w / 2) * view.zoom).toBeCloseTo(area.x + area.w / 2);
  });
});

describe("fitArea", () => {
  it("keeps the padding on every side when nothing covers the canvas", () => {
    expect(fitArea(1000, 800, NO_INSETS)).toEqual({ x: 60, y: 60, w: 880, h: 680 });
  });

  it("keeps clear of covered edges with a gap", () => {
    const area = fitArea(1000, 800, { top: 0, right: 0, bottom: 64, left: 70 });
    expect(area).toEqual({
      x: 70 + FIT_GAP,
      y: FIT_PADDING,
      w: 1000 - (70 + FIT_GAP) - FIT_PADDING,
      h: 800 - FIT_PADDING - (64 + FIT_GAP),
    });
  });

  it("uses the padding where a covered edge is thinner than it", () => {
    expect(fitArea(1000, 800, { top: 10, right: 0, bottom: 0, left: 0 }).y).toBe(FIT_PADDING);
  });

  it("keeps clear of a side panel when enough width remains", () => {
    const area = fitArea(1000, 800, { ...NO_INSETS, left: 70 }, 300);
    expect(area.x + area.w).toBe(1000 - 300 - FIT_GAP);
  });

  it("ignores the side panel on narrow screens but still avoids the toolbar", () => {
    const area = fitArea(412, 800, { ...NO_INSETS, left: 70 }, 240);
    expect(area.x).toBe(70 + FIT_GAP);
    expect(area.x + area.w).toBe(412 - FIT_PADDING);
  });

  it("avoids the toolbar even on the narrowest phones", () => {
    const area = fitArea(320, 800, { ...NO_INSETS, left: 70 }, 240);
    expect(area.x).toBe(70 + FIT_GAP);
    expect(area.w).toBe(320 - (70 + FIT_GAP) - FIT_PADDING);
  });
});

describe("fitView", () => {
  it("centres the box in the area at the largest zoom that fits", () => {
    const view = fitView({ x: 0, y: 0, w: 200, h: 100 }, { x: 100, y: 50, w: 400, h: 400 }, 0.1, 4);
    expect(view).toEqual({ x: 100, y: 150, zoom: 2 });
  });

  it("clamps the zoom", () => {
    expect(fitView({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 1000, h: 1000 }, 0.1, 1.5).zoom).toBe(1.5);
    expect(fitView({ x: 0, y: 0, w: 1e6, h: 10 }, { x: 0, y: 0, w: 100, h: 100 }, 0.1, 4).zoom).toBe(0.1);
  });
});

describe("fitView for content too large for the minimum zoom", () => {
  it("shows the start of the content instead of its empty middle", () => {
    const view = fitView({ x: -700, y: -200, w: 10_000_000, h: 400 }, { x: 60, y: 60, w: 1000, h: 600 }, 0.1, 1.5);
    expect(view.zoom).toBe(0.1);
    expect(view.x).toBeCloseTo(60 + 700 * 0.1);
    expect(view.y).toBeCloseTo(60 + 300 - 0 * 0.1);
  });
});

describe("fitting beside open panels", () => {
  const edges = { ...NO_INSETS, left: 70, bottom: 64 };
  const small = { w: 272, h: 96 };
  const tall = { w: 272, h: 700 };
  const wide = { x: 0, y: 0, w: 2000, h: 600 };

  it("goes below a small panel in the corner, so a wide board keeps the width", () => {
    const view = bestFit(wide, fitAreas(1280, 750, edges, { side: 0, corner: small }), 0.1, 1.5)!;
    expect(view.zoom).toBeCloseTo((1280 - (70 + FIT_GAP) - FIT_PADDING) / wide.w);
    expect(view.y).toBeGreaterThanOrEqual(small.h + FIT_GAP);
  });

  it("goes beside a tall one", () => {
    const view = bestFit(wide, fitAreas(1280, 750, edges, { side: 0, corner: tall }), 0.1, 1.5)!;
    expect(view.x + wide.w * view.zoom).toBeLessThanOrEqual(1280 - tall.w - FIT_GAP + 0.01);
  });

  it("stays clear of the column on the right in either case", () => {
    for (const area of fitAreas(1280, 750, edges, { side: 292, corner: { w: 564, h: 96 } })) expect(area.x + area.w).toBeLessThanOrEqual(1280 - 292 - FIT_GAP);
  });

  it("does not go beside panels that leave too little width", () => {
    expect(fitAreas(800, 750, edges, { side: 292, corner: { w: 564, h: 96 } })).toHaveLength(1);
  });

  it("finds no view where nothing is free", () => {
    expect(bestFit(wide, [{ x: 0, y: 0, w: 100, h: 0 }], 0.1, 1)).toBeUndefined();
  });
});
