import { afterEach, describe, expect, it, vi } from "vitest";
import { keysWith, read, removeAll, write } from "./storage";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
    clear: () => values.clear(),
  };
}

const blocked = (): never => {
  throw new DOMException("Storage is blocked", "SecurityError");
};

describe("storage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("writes, reads and removes values, in local storage unless asked for the session", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    vi.stubGlobal("sessionStorage", memoryStorage());
    write("a", "1");
    write("b", "2", "session");
    expect(read("a")).toBe("1");
    expect(read("b")).toBeUndefined();
    expect(read("b", "session")).toBe("2");
    write("a", undefined);
    expect(read("a")).toBeUndefined();
  });

  it("lists the keys with the prefix", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    for (const key of ["x:1", "y:1", "x:2"]) write(key, "v");
    expect(keysWith("x:").sort()).toEqual(["x:1", "x:2"]);
  });

  it("removes only the keys with the prefix", () => {
    vi.stubGlobal("localStorage", memoryStorage());
    for (const key of ["x:1", "x:2", "y:1"]) write(key, "v");
    removeAll("x:");
    expect([read("x:1"), read("x:2"), read("y:1")]).toEqual([undefined, undefined, "v"]);
  });

  it("finds nothing and drops writes when the browser blocks storage", () => {
    const storage = memoryStorage();
    storage.getItem = blocked;
    storage.setItem = blocked;
    storage.key = blocked;
    vi.stubGlobal("localStorage", storage);
    expect(read("a")).toBeUndefined();
    expect(() => write("a", "1")).not.toThrow();
    expect(() => removeAll("a")).not.toThrow();
    expect(keysWith("a")).toEqual([]);
  });
});
