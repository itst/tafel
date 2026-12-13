/** @vitest-environment happy-dom */
import { describe, expect, it } from "vitest";
import { frameItems } from "./frameIndex";
import { isValidItem } from "./sanitize";
import { templates, welcome } from "./templates";

const files = import.meta.glob<{ items?: unknown[] }>("../templates/*.tafel.json", { eager: true, import: "default" });
const rawItems = (file: string): unknown[] => files[`../templates/${file}.tafel.json`].items ?? [];

describe("templates", () => {
  it("offers the welcome board and the workshop templates", () => {
    expect(templates.length).toBeGreaterThan(5);
    expect(welcome.file).toBe("00-welcome");
  });

  it.each(templates.map((template) => [template.file, template] as const))("%s loads whole: every item survives validation", async (file, template) => {
    const board = await template.load();
    expect(board.name).toBe(template.name);
    expect(board.items).toHaveLength(rawItems(file).length);
    expect(board.items.length).toBeGreaterThan(0);
    expect(board.items.every(isValidItem)).toBe(true);
    expect(new Set(board.items.map((item) => item.id)).size).toBe(board.items.length);
    expect(frameItems(board.items).length).toBeGreaterThan(0);
  });
});
