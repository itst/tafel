import { describe, expect, it } from "vitest";
import { selectionText } from "./boardText";
import { createBoxItem, type Item, type Run } from "./model";
import type { VoteResult } from "../session/voting";

const note = (text: string, x: number, y: number, color = "#fff59d"): Item => ({ ...createBoxItem("sticky", { x, y, w: 100, h: 100 }, text), color }) as Item;
const words = (text: string, x: number, y: number): Item => createBoxItem("text", { x, y, w: 100, h: 40 }, text);
const frame = (title: string, x: number): Item => createBoxItem("frame", { x, y: 0, w: 900, h: 900 }, title);
const copied = (items: Item[], results: VoteResult[] = [], ids = items.map(({ id }) => id)) => selectionText(items, new Set(ids), results);
const result = (endedAt: number, totals: Record<string, number>, scope?: string): VoteResult => ({ round: String(endedAt), endedAt, totals, ...(scope ? { scope } : {}) });

describe("selectionText", () => {
  it("lists notes as they are read on the board, not as they are stacked", () => {
    expect(copied([note("three", 0, 110), note("two", 110, 5), note("one", 0, 0)]).text).toBe("- one\n- two\n- three");
  });

  it("keeps clusters apart, each with the one note of its own color as heading", () => {
    const { text, html } = copied([
      note("First day", 0, 0), note("Onboarding", 110, 0, "#90caf9"), note("Whom to ask", 0, 110),
      note("Files", 500, 0), note("Licenses", 610, 0),
    ]);
    expect(text).toBe("**Onboarding**\n\n- First day\n- Whom to ask\n\n- Files\n- Licenses");
    expect(html).toBe("<p><strong>Onboarding</strong></p><ul><li>First day</li><li>Whom to ask</li></ul><ul><li>Files</li><li>Licenses</li></ul>");
  });

  it("has no heading when several notes stand out or only two lie together", () => {
    expect(copied([note("a", 0, 0), note("b", 110, 0, "#90caf9"), note("c", 220, 0, "#ffcdd2"), note("d", 330, 0)]).text).not.toContain("**");
    expect(copied([note("a", 0, 0), note("b", 110, 0, "#90caf9")]).text).not.toContain("**");
  });

  it("takes grouped notes as one cluster wherever they lie", () => {
    const grouped = [note("a", 0, 0), note("b", 900, 0)].map((item) => ({ ...item, group: "g" }) as Item);
    expect(copied([...grouped, note("c", 450, 0)]).text).toBe("- a\n- b\n\n- c");
  });

  it("measures turned notes by the room they take up", () => {
    const turned = { ...createBoxItem("sticky", { x: 0, y: 0, w: 400, h: 40 }, "long"), angle: 90 } as Item;
    expect(copied([turned, note("under it", 150, 230)]).text).toBe("- long\n- under it");
  });

  it("shows the newest vote a note was part of, most votes first", () => {
    const [a, b, c] = [note("a", 0, 0), note("b", 110, 0), note("c", 220, 0)];
    const votes = [result(2, { [b.id]: 1 }), result(1, { [a.id]: 9, [c.id]: 3 })];
    expect(copied([a, b, c], votes).text).toBe("- b (1 vote)\n- a\n- c");
    expect(copied([a, b, c], votes.slice(1)).text).toBe("- a (9 votes)\n- c (3 votes)\n- b");
  });

  it("names the frames when one is selected or the notes lie in different ones", () => {
    const [one, two] = [frame("1 · Write", 0), frame("2 · Cluster", 1000)];
    const items = [two, one, note("b", 1100, 100), words("Move ideas", 1100, 20), note("a", 100, 100), note("loose", 3000, 0)];
    const notes = items.filter(({ kind }) => kind === "sticky").map(({ id }) => id);
    expect(copied(items).text).toBe("## 1 · Write\n\n- a\n\n## 2 · Cluster\n\nMove ideas\n\n- b\n\n## Not in a frame\n\n- loose");
    expect(copied(items, [], notes).text).toBe("## 1 · Write\n\n- a\n\n## 2 · Cluster\n\n- b\n\n## Not in a frame\n\n- loose");
    expect(copied(items, [], notes.slice(0, 1)).text).toBe("- b");
  });

  it("keeps formats in HTML, and text never acts as markup", () => {
    const runs: Run[] = [{ insert: "<b>" }, { insert: "x", attributes: { bold: true } }];
    const { html } = copied([{ ...note("<b>x", 0, 0), runs } as Item, note("# a", 110, 0)]);
    expect(html).toBe("<ul><li>&lt;b&gt;<b>x</b></li><li># a</li></ul>");
  });

  it("escapes in plain text only what Markdown would take as markup", () => {
    const plain = (text: string): string => copied([note(text, 0, 0), note("z", 110, 0)]).text.split("\n- z")[0].slice(2);
    expect(plain("# not a heading")).toBe("\\# not a heading");
    expect(plain("1. first")).toBe("1\\. first");
    expect(plain("*loud* and `code`")).toBe("\\*loud\\* and \\`code\\`");
    expect(plain("_quiet_")).toBe("\\_quiet\\_");
    expect(plain("<img src=x> [a](b)")).toBe("\\<img src=x> \\[a](b)");
    for (const harmless of ["5 * 3", "snake_case", "a < b", "[ ] open", "C#", "-5 degrees", "2 · Cluster (10 min)"]) expect(plain(harmless)).toBe(harmless);
  });

  it("keeps the lines of a text and joins those of a note", () => {
    expect(copied([words("one\n- two", 0, 0), note("a\nb", 0, 200)]).text).toBe("one\n\\- two\n\n- a b");
  });
});
