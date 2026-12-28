import { describe, expect, it } from "vitest";
import { center, createBoxItem, createConnector, type ConnectorItem, type Item } from "../board/model";
import { applyEdit, keptCopy } from "./textEditor";
import type { LabelContent } from "../board/runs";

const box = { x: 0, y: 0, w: 100, h: 100 };

describe("applyEdit", () => {
  it("sets the text of a note", () => {
    const note = createBoxItem("sticky", box, "old");
    expect(applyEdit([note], note.id, { text: "new" })).toEqual([{ ...note, text: "new" }]);
  });

  it("returns the same items when nothing changed or the item is gone", () => {
    const items: Item[] = [createBoxItem("sticky", box, "same")];
    expect(applyEdit(items, items[0].id, { text: "same" })).toBe(items);
    expect(applyEdit(items, "missing", { text: "x" })).toBe(items);
  });

  it("removes a text item left blank, but keeps a blank note", () => {
    const text = createBoxItem("text", box, "x");
    const note = createBoxItem("sticky", box, "x");
    expect(applyEdit([text], text.id, { text: "  " })).toEqual([]);
    expect(applyEdit([note], note.id, { text: "" })).toEqual([{ ...note, text: "" }]);
  });

  it("sets a connector's label and drops it when blank", () => {
    const connector = createConnector("a", "b");
    const labelled = applyEdit([connector], connector.id, { text: "yes" })[0] as ConnectorItem;
    expect(labelled.label).toBe("yes");
    expect(applyEdit([labelled], connector.id, { text: " " })).toEqual([connector]);
    expect(applyEdit([connector], connector.id, { text: "" })).toEqual([connector]);
  });

  it("stores where a new label was put and drops the position with the label", () => {
    const connector = createConnector("a", "b");
    const placed = applyEdit([connector], connector.id, { text: "yes" }, { text: "" }, 0.25);
    expect(placed).toEqual([{ ...connector, label: "yes", labelAt: 0.25 }]);
    expect(applyEdit(placed, connector.id, { text: "no" })).toEqual([{ ...connector, label: "no", labelAt: 0.25 }]);
    expect(applyEdit(placed, connector.id, { text: "" })).toEqual([connector]);
    expect(applyEdit([connector], connector.id, { text: "" }, { text: "" }, 0.25)).toEqual([connector]);
  });

  it("keeps a text someone else wrote meanwhile when nothing was typed", () => {
    const note = createBoxItem("sticky", box, "theirs");
    const items: Item[] = [note];
    expect(applyEdit(items, note.id, { text: "old" }, { text: "old" })).toBe(items);
    expect(applyEdit(items, note.id, { text: "mine" }, { text: "old" })).toEqual([{ ...note, text: "mine" }]);
  });

  it("still removes a new text item closed without typing", () => {
    const text = createBoxItem("text", box, "");
    expect(applyEdit([text], text.id, { text: "" }, { text: "" })).toEqual([]);
  });
});

describe("keptCopy", () => {
  const at = { x: 300, y: 200 };

  it.each(["sticky", "text", "cloud"] as const)("looks like the deleted %s, with the text typed", (kind) => {
    const item = { ...createBoxItem(kind, box, "old"), locked: true, group: "g" } as const;
    const copy = keptCopy(item, { text: "typed" }, at);
    const { locked: _locked, group: _group, ...look } = item;
    expect(copy).toEqual({ ...look, id: copy.id, text: "typed" });
    expect(copy.id).not.toBe(item.id);
  });

  it("is a note where the text was, if a frame or a connector was deleted", () => {
    for (const item of [createBoxItem("frame", box, "old"), createConnector("a", "b")]) {
      const copy = keptCopy(item, { text: "typed" }, at);
      expect(copy).toMatchObject({ kind: "sticky", text: "typed" });
      expect(center(copy)).toEqual(at);
    }
  });
});

describe("formats", () => {
  const bold = (text: string): LabelContent => ({ text, runs: [{ insert: text, attributes: { bold: true } }] });
  const note = createBoxItem("sticky", box, "old");

  it("counts formatting alone as an edit, and taking it off again", () => {
    const formatted = applyEdit([note], note.id, bold("old"), { text: "old" });
    expect(formatted).toEqual([{ ...note, ...bold("old") }]);
    expect(applyEdit(formatted, note.id, bold("old"))).toBe(formatted);
    expect(applyEdit(formatted, note.id, { text: "old" }, bold("old"))).toEqual([note]);
  });

  it("drops old formats with the text they belonged to", () => {
    expect(applyEdit([{ ...note, ...bold("old") } as Item], note.id, { text: "new" }, bold("old"))).toEqual([{ ...note, text: "new" }]);
  });

  it("keeps formats someone else set meanwhile when nothing was typed", () => {
    const items = [{ ...note, ...bold("theirs") } as Item];
    expect(applyEdit(items, note.id, { text: "old" }, { text: "old" })).toBe(items);
  });

  it("formats a connector's label and drops the formats with a blank one", () => {
    const connector = createConnector("a", "b");
    const labelled = applyEdit([connector], connector.id, bold("yes"), { text: "" });
    expect(labelled).toEqual([{ ...connector, label: "yes", runs: bold("yes").runs }]);
    expect(applyEdit(labelled, connector.id, { text: " " }, bold("yes"))).toEqual([connector]);
  });

  it("keeps the formats typed, not the deleted item's, in a copy", () => {
    const at = { x: 0, y: 0 };
    const item = { ...note, ...bold("old") } as Item;
    expect(keptCopy(item, { text: "typed" }, at)).not.toHaveProperty("runs");
    for (const source of [item, createConnector("a", "b"), createBoxItem("text", box, "x")]) {
      expect(keptCopy(source, bold("typed"), at)).toMatchObject(bold("typed"));
    }
  });
});
