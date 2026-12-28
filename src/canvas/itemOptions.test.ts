import { describe, expect, it } from "vitest";
import { applyOption, optionsState, sharedColors } from "./itemOptions";
import { createBoxItem, createConnector, DEFAULT_LINE_WIDTH, type FrameItem, LEGACY_FRAME_OPACITY, SEE_THROUGH_OPACITY, type Item, type ShapeItem } from "../board/model";
import { isValidItem } from "../board/sanitize";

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

  it("sets one font for an item with text, storing nothing for the standard one, and leaves locked items alone", () => {
    const mono = applyOption(shape, { font: "mono" });
    expect(mono).toEqual({ ...shape, font: "mono" });
    const serif = applyOption(mono, { font: "serif" });
    expect(serif).toEqual({ ...shape, typeface: "serif" });
    expect(applyOption(serif, { font: "serif" })).toBe(serif);
    expect(applyOption(serif, { font: "hand" })).toEqual({ ...shape, typeface: "hand" });
    expect(applyOption(serif, { font: "mono" })).toEqual(mono);
    const served = applyOption(mono, { font: "name:Company Sans" });
    expect(served).toEqual({ ...shape, typeface: "name:Company Sans" });
    expect(optionsState([served]).font).toBe("name:Company Sans");
    for (const item of [mono, serif, served]) expect(applyOption(item, { font: "standard" })).toEqual(shape);
    expect(applyOption(shape, { font: "standard" })).toBe(shape);
    for (const item of [frame, connector]) expect(applyOption(item, { font: "serif" })).toBe(item);
    const locked: Item = { ...shape, locked: true };
    expect(applyOption(locked, { font: "mono" })).toBe(locked);
  });

  it("sets an outline's width, color and dashes, storing nothing for the defaults", () => {
    for (const item of [shape, frame]) {
      const thick = applyOption(item, { lineWidth: 6 });
      expect(thick).toEqual({ ...item, lineWidth: 6 });
      expect(applyOption(thick, { lineWidth: 6 })).toBe(thick);
      expect(applyOption(thick, { lineWidth: DEFAULT_LINE_WIDTH })).toEqual(item);
      const dashed = applyOption(thick, { dashed: true });
      expect(dashed).toEqual({ ...thick, lineStyle: "dashed" });
      expect(applyOption(dashed, { dashed: false })).toEqual(thick);
      const red = applyOption(dashed, { lineColor: "#e53935" });
      expect(red).toEqual({ ...dashed, lineColor: "#e53935" });
      expect(applyOption(red, { lineColor: "#e53935" })).toBe(red);
      expect(isValidItem({ ...red })).toBe(true);
      expect(applyOption(red, "default-outline")).toEqual(item);
      expect(applyOption(item, "default-outline")).toBe(item);
    }
  });

  it("shows an outline that was off once it gets a color or dashes", () => {
    const none = applyOption(shape, { lineWidth: 0 });
    expect(none).toEqual({ ...shape, lineWidth: 0 });
    expect(applyOption(none, { lineColor: "#e53935" })).toEqual({ ...shape, lineColor: "#e53935" });
    expect(applyOption(none, { dashed: true })).toEqual({ ...shape, lineStyle: "dashed" });
  });

  it("gives outlines to unlocked shapes and frames only", () => {
    const locked: Item = { ...shape, locked: true };
    for (const item of [locked, connector, createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }), createBoxItem("text", { x: 0, y: 0, w: 100, h: 40 })])
      for (const option of [{ lineWidth: 6 }, { lineColor: "#e53935" }, { dashed: true }, "default-outline"] as const) expect(applyOption(item, option)).toBe(item);
  });

  it("produces valid items", () => {
    for (const item of [applyOption(connector, { ends: "both" }), applyOption(shape, { shape: "diamond" }), applyOption(shape, { seeThrough: true }), applyOption(shape, { font: "mono" }), applyOption(shape, { font: "hand" }), applyOption(frame, { seeThrough: true }), frame])
      expect(isValidItem({ ...item })).toBe(true);
  });
});

describe("optionsState", () => {
  it("tells what outlines have in common, and nothing without one", () => {
    expect(optionsState([shape, frame]).outline).toEqual({ width: DEFAULT_LINE_WIDTH, color: "", dashed: false });
    const thick: Item = { ...frame, lineWidth: 6, lineColor: "#e53935", lineStyle: "dashed" };
    expect(optionsState([thick]).outline).toEqual({ width: 6, color: "#e53935", dashed: true });
    expect(optionsState([shape, thick]).outline).toEqual({ width: null, color: null, dashed: null });
    expect(optionsState([connector]).outline).toBeUndefined();
  });

  it("hides options that apply to nothing selected and marks mixed selections", () => {
    expect(optionsState([connector])).toEqual({ colors: { fill: false, stroke: true }, route: "straight", ends: "end", shape: undefined, seeThrough: undefined, font: undefined });
    const state = optionsState([shape, { ...shape, id: "2", shape: "ellipse", font: "mono" }]);
    expect(state.shape).toBeNull();
    expect(state.font).toBeNull();
    expect(optionsState([shape]).font).toBe("standard");
    expect(optionsState([{ ...shape, font: "mono", typeface: "serif" }]).font).toBe("mono");
    expect(optionsState([{ ...shape, typeface: "from a later version" }]).font).toBeNull();
    expect(state.seeThrough).toBe(false);
    expect(optionsState([frame]).seeThrough).toBe(false);
    expect(optionsState([shape, applyOption(frame, { seeThrough: true })]).seeThrough).toBe(false);
    expect(optionsState([applyOption(shape, { seeThrough: true }), applyOption(frame, { seeThrough: true })]).seeThrough).toBe(true);
    expect(optionsState([frame]).shape).toBeUndefined();
  });
});

describe("colors, text sizes and routes", () => {
  const note = createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 });
  const image: Item = { id: "i", kind: "image", x: 0, y: 0, w: 1, h: 1, src: "" };

  it("color what they are for and nothing else", () => {
    expect(applyOption(note, { color: "#e53935", target: "fill" })).toEqual({ ...note, color: "#e53935" });
    expect(applyOption(connector, { color: "#e53935", target: "stroke" })).toEqual({ ...connector, color: "#e53935" });
    for (const [item, target] of [[note, "stroke"], [connector, "fill"], [image, "fill"], [image, "stroke"]] as const) expect(applyOption(item, { color: "#e53935", target })).toBe(item);
    expect(applyOption(note, { color: note.kind === "sticky" ? note.color : "", target: "fill" })).toBe(note);
    expect(optionsState([note, image]).colors).toEqual({ fill: true, stroke: false });
    expect(optionsState([{ ...note, locked: true }, connector]).colors).toEqual({ fill: false, stroke: true });
  });

  it("step the text size up to either end", () => {
    expect(applyOption(shape, { fontSizeStep: 1 })).toEqual({ ...shape, fontSize: 20 });
    const [smallest, largest] = [{ ...shape, fontSize: 10 }, { ...shape, fontSize: 200 }];
    expect(applyOption(smallest, { fontSizeStep: -1 })).toBe(smallest);
    expect(applyOption(largest, { fontSizeStep: 1 })).toBe(largest);
    expect(applyOption(frame, { fontSizeStep: 1 })).toBe(frame);
    expect(optionsState([shape, frame]).fontSize).toEqual({ size: 18, smallest: false, largest: false });
    expect(optionsState([smallest, largest]).fontSize).toEqual({ size: null, smallest: true, largest: true });
  });

  it("say nothing about the text size of locked items, which cannot change", () => {
    expect(optionsState([{ ...shape, locked: true }]).fontSize).toBeUndefined();
  });

  it("set a route, storing nothing for the straight one", () => {
    const angled = applyOption(connector, { route: "angled" });
    expect(angled).toEqual({ ...connector, route: "angled" });
    expect(applyOption(angled, { route: "angled" })).toBe(angled);
    expect(applyOption(angled, { route: "straight" })).toEqual(connector);
    expect(optionsState([angled, connector]).route).toBeNull();
    expect(optionsState([shape]).route).toBeUndefined();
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

describe("the angle", () => {
  const note = createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 });
  const frame = createBoxItem("frame", { x: 0, y: 0, w: 100, h: 100 });

  it("is shown for exactly one item that can turn", () => {
    expect(optionsState([note]).angle).toBe(0);
    expect(optionsState([{ ...note, angle: 47 }]).angle).toBe(47);
    for (const selected of [[], [note, note], [note, frame], [frame], [{ ...note, locked: true as const }], [createConnector("a", "b")]]) {
      expect(optionsState(selected).angle).toBeUndefined();
    }
  });
});

describe("sharedColors", () => {
  const colored = (color: string): Item => ({ ...shape, id: color, color });

  it("names the color all share, null for a mix and undefined where a target does not apply", () => {
    expect(sharedColors([colored("#ffffff"), { ...colored("#ffffff"), id: "other" }])).toEqual({ fill: "#ffffff", stroke: undefined });
    expect(sharedColors([colored("#ffffff"), colored("#fff176"), connector])).toEqual({ fill: null, stroke: connector.color });
    expect(sharedColors([{ ...colored("#ffffff"), locked: true }])).toEqual({ fill: undefined, stroke: undefined });
  });
});
