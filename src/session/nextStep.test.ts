import { describe, expect, it } from "vitest";
import { frameOutline } from "../board/frameIndex";
import { containsBox, createBoxItem, createConnector, intersects, isBoxItem, isLocked, type BoxItem, type ConnectorItem, type Item } from "../board/model";
import { copyToFrame, nextFrame, selectedStickies, stepButtonCount, stepButtonForm, stickiesInFrame, type StepCopy } from "./nextStep";
import { templatesFor } from "../board/templates";

const a = createBoxItem("frame", { x: 0, y: 0, w: 600, h: 600 }, "A");
const b = createBoxItem("frame", { x: 1000, y: 0, w: 600, h: 600 }, "B");
const sticky = (x: number, y: number, more: Partial<BoxItem> = {}): BoxItem => ({ ...createBoxItem("sticky", { x, y, w: 160, h: 160 }, `at ${x} ${y}`), ...more }) as BoxItem;
const text = (x: number, y: number, w = 160, h = 160): BoxItem => createBoxItem("text", { x, y, w, h }, "Instructions");
const find = (items: Item[], id: string): BoxItem => items.find((item) => item.id === id) as BoxItem;
const copiesOf = (copy: StepCopy): BoxItem[] => copy.items.filter((item): item is BoxItem => copy.copies.has(item.id) && isBoxItem(item));
const overlapping = (boxes: BoxItem[]): boolean => boxes.some((box, i) => boxes.slice(i + 1).some((other) => intersects(box, other)));

/** `copyToFrame` where it has to copy something. */
function copied(items: Item[], ids: ReadonlySet<string>, to: string, from?: string): StepCopy {
  const copy = copyToFrame(items, ids, to, from);
  if (!copy) throw new Error("Nothing was copied");
  return copy;
}

describe("stickiesInFrame", () => {
  it("takes unlocked stickies fully inside the frame", () => {
    const inside = sticky(40, 40);
    const items = [a, b, inside, sticky(240, 40, { locked: true }), sticky(500, 40), text(40, 300), createBoxItem("rect", { x: 300, y: 300, w: 100, h: 100 })];
    expect(stickiesInFrame(items, a.id)).toEqual(new Set([inside.id]));
  });

  it("leaves out stickies already in the target", () => {
    const inner = createBoxItem("frame", { x: 300, y: 300, w: 300, h: 300 }, "Inner");
    const outside = sticky(40, 40);
    expect(stickiesInFrame([a, inner, outside, sticky(320, 320)], a.id, inner.id)).toEqual(new Set([outside.id]));
  });

  it("finds nothing in what is no frame", () => {
    const only = sticky(40, 40);
    expect(stickiesInFrame([a, only], only.id).size).toBe(0);
    expect(stickiesInFrame([a, only], "gone").size).toBe(0);
  });
});

it("takes selected stickies even if locked, and nothing else selected", () => {
  const [open, locked, unselected, there] = [sticky(40, 40), sticky(240, 40, { locked: true }), sticky(40, 240), sticky(1040, 40)];
  const label = text(240, 240);
  const items = [a, b, open, locked, unselected, there, label];
  const selection = new Set([open.id, locked.id, there.id, label.id, a.id]);
  expect(selectedStickies(items, selection, b.id)).toEqual(new Set([open.id, locked.id]));
  expect(selectedStickies(items, selection)).toEqual(new Set([open.id, locked.id, there.id]));
});

describe("nextFrame", () => {
  it("follows the order of the Frames panel", () => {
    expect(nextFrame([b, a], a.id)).toBe(b.id);
    expect(nextFrame([b, a], b.id)).toBeUndefined();
    expect(nextFrame([b, a], "gone")).toBeUndefined();
  });

  it("goes by the order people gave the frames, not by their position", async () => {
    const { items } = await templatesFor("en").find((template) => template.file === "10-decision")!.load();
    const named = (title: string): string => frameOutline(items).find((frame) => frame.title.startsWith(title))!.id;
    expect(nextFrame(items, named("3 · Criteria"))).toBe(named("4 · Compare"));
  });
});

describe("the button on a frame", () => {
  it("counts what would be copied to the next frame", () => {
    const inner = createBoxItem("frame", { x: 300, y: 300, w: 300, h: 300 }, "Inner");
    const items = [a, inner, b, sticky(40, 40), sticky(40, 300), sticky(320, 320), sticky(240, 40, { locked: true })];
    expect(nextFrame(items, a.id)).toBe(inner.id);
    expect(stepButtonCount(items, a.id)).toBe(2);
  });

  it("has nothing to offer without open stickies, after the last frame and without a frame", () => {
    const items = [a, b, sticky(40, 40, { locked: true }), sticky(1040, 40)];
    expect(stepButtonCount(items, a.id)).toBe(0);
    expect(stepButtonCount(items, b.id)).toBe(0);
    expect(stepButtonCount(items, items[3].id)).toBe(0);
    expect(stepButtonCount(items, undefined)).toBe(0);
  });

  it("shrinks to an arrow beside a long title or on a small frame, and goes on a tiny one", () => {
    expect(stepButtonForm(600, 300, 200)).toBe("full");
    expect(stepButtonForm(512, 300, 200)).toBe("full");
    expect(stepButtonForm(511, 300, 200)).toBe("arrow");
    expect(stepButtonForm(239, 0, 200)).toBe("arrow");
    expect(stepButtonForm(120, 500, 200)).toBe("arrow");
    expect(stepButtonForm(119, 0, 200)).toBeUndefined();
  });
});

describe("copyToFrame", () => {
  it("copies text, formats, color, size and group, unlocked", () => {
    const runs = [{ insert: "bold", attributes: { bold: true } }];
    const first = sticky(40, 200, { text: "bold", runs, color: "#90caf9", w: 200, group: "g", locked: true } as Partial<BoxItem>);
    const second = sticky(300, 200, { group: "g" });
    const copies = copiesOf(copied([a, b, first, second], new Set([first.id, second.id]), b.id, a.id));
    expect(copies).toHaveLength(2);
    const { id: _id, x: _x, y: _y, group: _group, locked: _locked, ...look } = first;
    expect(copies[0]).toMatchObject(look);
    expect(copies.some(isLocked)).toBe(false);
    expect(copies[0].group).toBeDefined();
    expect(copies[0].group).not.toBe("g");
    expect(copies[1].group).toBe(copies[0].group);
  });

  it("locks the originals and leaves them in place", () => {
    const original = sticky(40, 200);
    const { items } = copied([a, b, original], new Set([original.id]), b.id, a.id);
    expect(find(items, original.id)).toEqual({ ...original, locked: true });
  });

  it("copies arrows between copied stickies and locks the originals", () => {
    const [one, two, other] = [sticky(40, 40), sticky(240, 40), sticky(40, 240)];
    const [between, away] = [createConnector(one.id, two.id), createConnector(one.id, other.id)];
    const { items, copies } = copied([a, b, one, two, other, between, away], new Set([one.id, two.id]), b.id, a.id);
    const connectors = items.filter((item): item is ConnectorItem => item.kind === "connector");
    expect(connectors).toHaveLength(3);
    const added = connectors.find((item) => item.id !== between.id && item.id !== away.id)!;
    expect(new Set([added.from, added.to])).toEqual(copies);
    expect(isLocked(added)).toBe(false);
    expect(isLocked(connectors.find((item) => item.id === between.id)!)).toBe(true);
    expect(connectors.find((item) => item.id === away.id)).toBe(away);
  });

  it("keeps the arrangement when it fits, in front of everything else", () => {
    const original = sticky(40, 200);
    const copy = copied([original, a, b], new Set([original.id]), b.id, a.id);
    expect(copiesOf(copy)[0]).toMatchObject({ x: 1040, y: 200 });
    expect(copy.outside).toBe(0);
    expect(copy.copies.has(copy.items.at(-1)!.id)).toBe(true);
  });

  it("lays copies out when something is in the way", () => {
    const [original, there] = [sticky(40, 200), text(1040, 200)];
    const copy = copied([a, b, original, there], new Set([original.id]), b.id, a.id);
    expect(intersects(copiesOf(copy)[0], there)).toBe(false);
    expect(copy.outside).toBe(0);
  });

  it("says how many did not fit", () => {
    const originals = Array.from({ length: 20 }, (_, i) => sticky((i % 5) * 200, Math.floor(i / 5) * 200));
    const copy = copied([a, b, ...originals], new Set(originals.map((item) => item.id)), b.id, a.id);
    expect(copy.copies.size).toBe(20);
    expect(copy.outside).toBe(copiesOf(copy).filter((item) => !containsBox(b, item)).length);
    expect(copy.outside).toBeGreaterThan(0);
    expect(overlapping(copiesOf(copy))).toBe(false);
  });

  it("brings only latecomers the second time", () => {
    const first = sticky(40, 200);
    const once = copied([a, b, first], stickiesInFrame([a, b, first], a.id, b.id), b.id, a.id);
    const late = sticky(60, 220);
    const items = [...once.items, late];
    const twice = copied(items, stickiesInFrame(items, a.id, b.id), b.id, a.id);
    expect(twice.copies.size).toBe(1);
    expect(overlapping([...copiesOf(once), ...copiesOf(twice)])).toBe(false);
  });

  it("does nothing without stickies or target", () => {
    const original = sticky(40, 200);
    expect(copyToFrame([a, b, original], new Set(), b.id, a.id)).toBeUndefined();
    expect(copyToFrame([a, b, original], new Set([a.id]), b.id)).toBeUndefined();
    expect(copyToFrame([a, original], new Set([original.id]), b.id, a.id)).toBeUndefined();
  });
});

it.each(["en", "de"])("brings three winners into the Top 3 of the Brainstorm template, below its text (%s)", async (language) => {
  const { items } = await templatesFor(language).find((template) => template.file === "02-brainstorm")!.load();
  const step = (number: number): BoxItem => items.find((item): item is BoxItem => item.kind === "frame" && item.text.startsWith(`${number} ·`))!;
  const [cluster, top] = [step(2), step(4)];
  const winners = [0, 1, 2].map((i) => sticky(cluster.x + 40 + i * 400, cluster.y + 300 + i * 100));
  const copy = copied([...items, ...winners], new Set(winners.map((item) => item.id)), top.id);
  const instructions = items.filter((item): item is BoxItem => item.kind === "text" && containsBox(top, item));
  expect(instructions).toHaveLength(1);
  expect(copy.outside).toBe(0);
  expect(overlapping([...instructions, ...copiesOf(copy)])).toBe(false);
});
