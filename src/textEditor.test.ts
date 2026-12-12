import { describe, expect, it } from "vitest";
import { center, createBoxItem, createConnector, type ConnectorItem, type Item } from "./model";
import { applyEdit, keptCopy } from "./textEditor";

const box = { x: 0, y: 0, w: 100, h: 100 };

describe("applyEdit", () => {
  it("sets the text of a note", () => {
    const note = createBoxItem("sticky", box, "old");
    expect(applyEdit([note], note.id, "new")).toEqual([{ ...note, text: "new" }]);
  });

  it("returns the same items when nothing changed or the item is gone", () => {
    const items: Item[] = [createBoxItem("sticky", box, "same")];
    expect(applyEdit(items, items[0].id, "same")).toBe(items);
    expect(applyEdit(items, "missing", "x")).toBe(items);
  });

  it("removes a text item left blank, but keeps a blank note", () => {
    const text = createBoxItem("text", box, "x");
    const note = createBoxItem("sticky", box, "x");
    expect(applyEdit([text], text.id, "  ")).toEqual([]);
    expect(applyEdit([note], note.id, "")).toEqual([{ ...note, text: "" }]);
  });

  it("sets a connector's label and drops it when blank", () => {
    const connector = createConnector("a", "b");
    const labelled = applyEdit([connector], connector.id, "yes")[0] as ConnectorItem;
    expect(labelled.label).toBe("yes");
    expect(applyEdit([labelled], connector.id, " ")).toEqual([connector]);
    expect(applyEdit([connector], connector.id, "")).toEqual([connector]);
  });

  it("stores where a new label was put and drops the position with the label", () => {
    const connector = createConnector("a", "b");
    const placed = applyEdit([connector], connector.id, "yes", "", 0.25);
    expect(placed).toEqual([{ ...connector, label: "yes", labelAt: 0.25 }]);
    expect(applyEdit(placed, connector.id, "no")).toEqual([{ ...connector, label: "no", labelAt: 0.25 }]);
    expect(applyEdit(placed, connector.id, "")).toEqual([connector]);
    expect(applyEdit([connector], connector.id, "", "", 0.25)).toEqual([connector]);
  });

  it("keeps a text someone else wrote meanwhile when nothing was typed", () => {
    const note = createBoxItem("sticky", box, "theirs");
    const items: Item[] = [note];
    expect(applyEdit(items, note.id, "old", "old")).toBe(items);
    expect(applyEdit(items, note.id, "mine", "old")).toEqual([{ ...note, text: "mine" }]);
  });

  it("still removes a new text item closed without typing", () => {
    const text = createBoxItem("text", box, "");
    expect(applyEdit([text], text.id, "", "")).toEqual([]);
  });
});

describe("keptCopy", () => {
  const at = { x: 300, y: 200 };

  it.each(["sticky", "text", "cloud"] as const)("looks like the deleted %s, with the text typed", (kind) => {
    const item = { ...createBoxItem(kind, box, "old"), locked: true, group: "g" } as const;
    const copy = keptCopy(item, "typed", at);
    const { locked: _locked, group: _group, ...look } = item;
    expect(copy).toEqual({ ...look, id: copy.id, text: "typed" });
    expect(copy.id).not.toBe(item.id);
  });

  it("is a note where the text was, if a frame or a connector was deleted", () => {
    for (const item of [createBoxItem("frame", box, "old"), createConnector("a", "b")]) {
      const copy = keptCopy(item, "typed", at);
      expect(copy).toMatchObject({ kind: "sticky", text: "typed" });
      expect(center(copy)).toEqual(at);
    }
  });
});
