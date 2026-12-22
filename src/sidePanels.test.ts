import { describe, expect, it } from "vitest";
import { SidePanels } from "./sidePanels";

describe("SidePanels", () => {
  it("shows one panel at a time in a small window", () => {
    const panels = new SidePanels(true);
    panels.toggle("frames");
    expect(panels.shown).toBe("frames");
    panels.toggle("voting");
    expect(panels.shown).toBe("voting");
    panels.toggle("voting");
    expect(panels.shown).toBeUndefined();
  });

  it("leaves large windows alone, and starts closed when the window changes", () => {
    const panels = new SidePanels(false);
    panels.toggle("frames");
    expect(panels.shown).toBeUndefined();
    panels.resize(true);
    panels.toggle("frames");
    panels.resize(false);
    expect(panels.shown).toBeUndefined();
  });

  it("tells only of changes", () => {
    const panels = new SidePanels(true);
    let told = 0;
    panels.onChange(() => told++);
    panels.close();
    panels.resize(true);
    expect(told).toBe(0);
    panels.toggle("frames");
    panels.close();
    expect(told).toBe(2);
  });
});
