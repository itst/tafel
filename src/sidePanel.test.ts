import { describe, expect, it } from "vitest";
import { SidePanel } from "./sidePanel";

describe("SidePanel", () => {
  it("opens and closes in a small window", () => {
    const panel = new SidePanel(true);
    panel.toggle();
    expect(panel.open).toBe(true);
    panel.toggle();
    expect(panel.open).toBe(false);
  });

  it("leaves large windows alone, and starts closed when the window changes", () => {
    const panel = new SidePanel(false);
    panel.toggle();
    expect(panel.open).toBe(false);
    panel.resize(true);
    panel.toggle();
    panel.resize(false);
    expect(panel.open).toBe(false);
  });

  it("tells only of changes", () => {
    const panel = new SidePanel(true);
    let told = 0;
    panel.onChange(() => told++);
    panel.close();
    panel.resize(true);
    expect(told).toBe(0);
    panel.toggle();
    panel.close();
    expect(told).toBe(2);
  });
});
