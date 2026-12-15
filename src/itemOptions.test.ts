import { describe, expect, it } from "vitest";
import { applyOption, optionsState } from "./itemOptions";
import { createBoxItem, createConnector, type FrameItem, LEGACY_FRAME_OPACITY, SEE_THROUGH_OPACITY, type Item, type ShapeItem } from "./model";
import { isValidItem } from "./sanitize";

const shape = createBoxItem("rect", { x: 0, y: 0, w: 100, h: 60 }, "A") as ShapeItem;
const connector = createConnector("a", "b");
const frame = createBoxItem("frame", { x: 0, y: 0, w: 400, h: 300 }) as FrameItem;

describe("applyOption", () => {
  it("sets and clears arrowheads, storing nothing for the default", () => {
    const none = applyOption(connector, { ends: "none" });
    expect(none).toMatchObject({ ends: "none" });
    expect("ends" in applyOption(none, { ends: "end" })).toBe(false);
    expect(applyOption(connector, { ends: "end" })).toBe(connector);
  });

  it("switches shape outlines and toggles see-through fills on shapes only", () => {
    expect(applyOption(shape, { shape: "diamond" })).toMatchObject({ shape: "diamond" });
    const clear = applyOption(shape, { seeThrough: true });
    expect(clear).toMatchObject({ fillOpacity: SEE_THROUGH_OPACITY });
    expect("fillOpacity" in applyOption(clear, { seeThrough: false })).toBe(false);
    expect(applyOption(connector, { shape: "diamond" })).toBe(connector);
  });

  it("makes new frames opaque and toggles see-through fills on frames too", () => {
    expect(frame.fillOpacity).toBe(1);
    const clear = applyOption(frame, { seeThrough: true });
    expect(clear).toMatchObject({ fillOpacity: SEE_THROUGH_OPACITY });
    expect(applyOption(clear, { seeThrough: false })).toMatchObject({ fillOpacity: 1 });
    expect(applyOption(frame, { seeThrough: false })).toBe(frame);
  });

  it("counts frames saved before frame opacity existed as see-through and makes them opaque on request", () => {
    const { fillOpacity: _opacity, ...legacy } = frame;
    expect(optionsState([legacy]).seeThrough).toBe(true);
    expect(applyOption(legacy, { seeThrough: true })).toBe(legacy);
    expect(applyOption(legacy, { seeThrough: false })).toMatchObject({ fillOpacity: 1 });
    expect(LEGACY_FRAME_OPACITY).toBe(0.6);
  });

  it("toggles the fixed-width font on labelled items and leaves locked items alone", () => {
    const mono = applyOption(shape, { mono: true });
    expect(mono).toMatchObject({ font: "mono" });
    expect("font" in applyOption(mono, { mono: false })).toBe(false);
    const locked: Item = { ...shape, locked: true };
    expect(applyOption(locked, { mono: true })).toBe(locked);
  });

  it("produces valid items", () => {
    for (const item of [applyOption(connector, { ends: "both" }), applyOption(shape, { shape: "diamond" }), applyOption(shape, { seeThrough: true }), applyOption(shape, { mono: true }), applyOption(frame, { seeThrough: true }), frame])
      expect(isValidItem({ ...item })).toBe(true);
  });
});

describe("optionsState", () => {
  it("hides options that apply to nothing selected and marks mixed selections", () => {
    expect(optionsState([connector])).toEqual({ ends: "end", shape: undefined, seeThrough: undefined, mono: undefined });
    const state = optionsState([shape, { ...shape, id: "2", shape: "ellipse", font: "mono" }]);
    expect(state.shape).toBeNull();
    expect(state.mono).toBe(false);
    expect(state.seeThrough).toBe(false);
    expect(optionsState([frame]).seeThrough).toBe(false);
    expect(optionsState([shape, applyOption(frame, { seeThrough: true })]).seeThrough).toBe(false);
    expect(optionsState([applyOption(shape, { seeThrough: true }), applyOption(frame, { seeThrough: true })]).seeThrough).toBe(true);
    expect(optionsState([frame]).shape).toBeUndefined();
  });
});

describe("formats", () => {
  const bold = { format: "bold", on: true } as const;
  const labelled = { ...connector, label: "yes" };

  it("sets and takes off a format on a whole label", () => {
    for (const item of [shape, labelled]) {
      const formatted = applyOption(item, bold);
      expect(formatted).toMatchObject({ runs: [{ attributes: { bold: true } }] });
      expect(isValidItem(formatted)).toBe(true);
      expect(applyOption(formatted, bold)).toBe(formatted);
      expect(applyOption(formatted, { format: "bold", on: false })).toEqual(item);
    }
  });

  it("leaves alone what has no text to format", () => {
    const image: Item = { id: "i", kind: "image", x: 0, y: 0, w: 1, h: 1, src: "" };
    for (const item of [frame, image, connector, { ...shape, text: "" }, { ...shape, locked: true as const }]) {
      expect(applyOption(item, bold)).toBe(item);
      expect(optionsState([item]).formats).toBeUndefined();
    }
  });

  it("shows a format as on only when all text has it", () => {
    const formatted = applyOption(shape, bold);
    expect(optionsState([formatted]).formats).toEqual({ bold: true, italic: false, strike: false });
    expect(optionsState([formatted, labelled]).formats).toEqual({ bold: false, italic: false, strike: false });
    expect(optionsState([formatted, frame, connector]).formats?.bold).toBe(true);
  });
});
