import { describe, expect, it } from "vitest";
import { whenChanged } from "./memo";

describe("whenChanged", () => {
  it("runs on the first call and whenever an argument is a different object or value", () => {
    const calls: unknown[][] = [];
    const run = whenChanged((items: number[], zoom: number) => calls.push([items, zoom]));
    const items = [1, 2];
    run(items, 1);
    run(items, 1);
    expect(calls).toHaveLength(1);
    run(items, 2);
    run([1, 2], 2);
    expect(calls).toHaveLength(3);
  });

  it("compares by identity, so an equal but new object counts as a change", () => {
    let count = 0;
    const run = whenChanged((_selection: ReadonlySet<string>) => count++);
    run(new Set(["a"]));
    run(new Set(["a"]));
    expect(count).toBe(2);
  });

  it("treats NaN as unchanged", () => {
    let count = 0;
    const run = whenChanged((_zoom: number) => count++);
    run(NaN);
    run(NaN);
    expect(count).toBe(1);
  });
});
