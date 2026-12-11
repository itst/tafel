import { describe, expect, it } from "vitest";
import { Listeners } from "./listeners";

describe("Listeners", () => {
  it("calls listeners in order with the event's arguments until they are removed", () => {
    const listeners = new Listeners<[number]>();
    const calls: string[] = [];
    const removeA = listeners.add((n) => calls.push(`a${n}`));
    listeners.add((n) => calls.push(`b${n}`));
    listeners.emit(1);
    removeA();
    listeners.emit(2);
    listeners.clear();
    listeners.emit(3);
    expect(calls).toEqual(["a1", "b1", "b2"]);
  });

  it("calls only the listeners present when the event started", () => {
    const listeners = new Listeners();
    const calls: string[] = [];
    listeners.add(() => {
      calls.push("first");
      listeners.add(() => calls.push("added"));
    });
    listeners.emit();
    expect(calls).toEqual(["first"]);
  });
});
