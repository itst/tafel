import { describe, expect, it } from "vitest";
import { GATHER_TTL_MS, gatherToFollow, newGather, parseGather } from "./gather";

const box = { x: 0, y: 0, w: 800, h: 600 };

describe("parseGather", () => {
  it("keeps a well-formed gather", () => {
    const gather = newGather(box, 1_000);
    expect(parseGather(JSON.parse(JSON.stringify(gather)))).toEqual(gather);
  });

  it("keeps whether it calls to a frame, and takes anything but true for no", () => {
    const gather = newGather(box, 1_000, true);
    expect(parseGather(JSON.parse(JSON.stringify(gather)))).toMatchObject({ box, frame: true });
    expect(parseGather({ ...gather, frame: "yes" })).toMatchObject({ box, frame: false });
    expect(parseGather({ id: gather.id, at: gather.at, box })).toMatchObject({ box, frame: false });
  });

  it("rejects a gather with an empty box or a text for a number", () => {
    expect(parseGather({ id: "a", at: 1, box: { ...box, w: 0 } })).toBeUndefined();
    expect(parseGather({ id: "a", at: "1", box })).toBeUndefined();
    expect(parseGather(null)).toBeUndefined();
    expect(parseGather({ id: "a", at: 1 })).toBeUndefined();
  });
});

describe("gatherToFollow", () => {
  it("follows the newest gather of a moderator once", () => {
    const g = newGather(box, 1_000);
    expect(gatherToFollow([{ moderating: true, gather: g }], new Set(), 2_000, 60_000)).toBe(g);
    expect(gatherToFollow([{ moderating: true, gather: g }], new Set([g.id]), 2_000, 60_000)).toBeUndefined();
  });

  it("picks the later of two moderators' gathers", () => {
    const early = newGather(box, 1_000);
    const late = newGather(box, 1_500);
    const peers = [
      { moderating: true, gather: late },
      { moderating: true, gather: early },
    ];
    expect(gatherToFollow(peers, new Set(), 2_000, 60_000)).toBe(late);
  });

  it("ignores a gather from someone not moderating, an old one and one from the future", () => {
    const g = newGather(box, 1_000);
    expect(gatherToFollow([{ moderating: false, gather: g }], new Set(), 2_000, 60_000)).toBeUndefined();
    expect(gatherToFollow([{ moderating: true, gather: g }], new Set(), 1_000 + GATHER_TTL_MS + 1, 60_000)).toBeUndefined();
    expect(gatherToFollow([{ moderating: true, gather: newGather(box, 100_000) }], new Set(), 2_000, 60_000)).toBeUndefined();
  });
});
