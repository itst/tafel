/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VoterIds } from "./voterIds";

describe("VoterIds", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("gives one id per round, also after a reload", () => {
    const ids = new VoterIds();
    const id = ids.of("board", "round-1");
    expect(ids.of("board", "round-1")).toBe(id);
    expect(new VoterIds().of("board", "round-1")).toBe(id);
    expect(ids.of("board", "round-2")).not.toBe(id);
  });

  it("gives the same id for a round that went on on another board, also after a reload", () => {
    const id = new VoterIds().of("board", "round-1");
    const ids = new VoterIds();
    expect(ids.of("copy", "round-1")).toBe(id);
    expect(ids.of("copy", "ound-1")).not.toBe(id);
  });

  it("keeps the id of a copied round when the first board starts another", () => {
    const ids = new VoterIds();
    const id = ids.of("board", "round-1");
    ids.of("copy", "round-1");
    ids.of("board", "round-2");
    expect(new VoterIds().of("copy", "round-1")).toBe(id);
  });

  it("forgets the stored ids of a board's earlier rounds, not those of other boards", () => {
    const ids = new VoterIds();
    ids.of("board", "round-1");
    const other = ids.of("other", "round-1");
    ids.of("board", "round-2");
    expect(Object.keys(localStorage).filter((key) => key.includes(":board:"))).toHaveLength(1);
    expect(new VoterIds().of("other", "round-1")).toBe(other);
  });

  it("keeps one id per round in a browser that cannot store anything", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const ids = new VoterIds();
    const id = ids.of("board", "round-1");
    expect(ids.of("board", "round-1")).toBe(id);
    expect(ids.of("copy", "round-1")).toBe(id);
  });
});
