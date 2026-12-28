import { describe, expect, it } from "vitest";
import { createBoxItem, newId, type Item } from "../board/model";
import {
  addVote,
  isVotable,
  normalizeSettings,
  parseBallot,
  parseResult,
  parseRound,
  ranked,
  removeVote,
  tally,
  votableIds,
  votesUsed,
  type Ballot,
  type Round,
  type VoteResult,
} from "./voting";

const box = { x: 0, y: 0, w: 100, h: 100 };
const sticky = (x = 0): Item => createBoxItem("sticky", { ...box, x });
const round = (votesPerPerson: number, allowStacking: boolean, scope?: string): Round => ({
  id: newId(),
  startedAt: 1,
  votesPerPerson,
  allowStacking,
  ...(scope ? { scope } : {}),
});

describe("normalizeSettings", () => {
  it("clamps votes per person to an integer from 1 to 20", () => {
    expect(normalizeSettings({ votesPerPerson: 0, allowStacking: false }).votesPerPerson).toBe(1);
    expect(normalizeSettings({ votesPerPerson: 25, allowStacking: false }).votesPerPerson).toBe(20);
    expect(normalizeSettings({ votesPerPerson: 2.7, allowStacking: false }).votesPerPerson).toBe(2);
  });

  it("turns stacking off for a single vote", () => {
    expect(normalizeSettings({ votesPerPerson: 1, allowStacking: true }).allowStacking).toBe(false);
    expect(normalizeSettings({ votesPerPerson: 2, allowStacking: true }).allowStacking).toBe(true);
  });
});

describe("votableIds", () => {
  const image = { ...createBoxItem("sticky", box), kind: "image", src: "data:" } as unknown as Item;
  const frame = createBoxItem("frame", { x: 500, y: 500, w: 300, h: 300 });
  const inside = createBoxItem("sticky", { x: 520, y: 520, w: 50, h: 50 });
  const overlapping = createBoxItem("sticky", { x: 750, y: 520, w: 100, h: 50 });
  const items: Item[] = [
    sticky(),
    createBoxItem("rect", box),
    image,
    createBoxItem("text", box),
    createBoxItem("frame", box),
    { id: newId(), kind: "ink" } as unknown as Item,
    { id: newId(), kind: "connector", from: "a", to: "b" } as unknown as Item,
    frame,
    inside,
    overlapping,
  ];

  it("includes stickies, shapes and images only", () => {
    const ids = votableIds(items);
    expect([...ids].sort()).toEqual([items[0].id, items[1].id, image.id, inside.id, overlapping.id].sort());
  });

  it("limits to items fully inside the scope frame", () => {
    expect([...votableIds(items, frame.id)]).toEqual([inside.id]);
  });

  it("leaves out locked items: a template's fixed parts are not ideas to vote on", () => {
    const locked = { ...sticky(), locked: true } as Item;
    expect(votableIds([...items, locked]).has(locked.id)).toBe(false);
    expect(votableIds([locked]).size).toBe(0);
  });

  it("is empty for an unknown scope", () => {
    expect(votableIds(items, newId()).size).toBe(0);
  });
});

describe("addVote, removeVote and votesUsed", () => {
  const a = newId();
  const b = newId();
  const c = newId();
  const votable = new Set([a, b, c]);

  it("refuses a second vote on one item without stacking and a vote over the limit", () => {
    const r = round(3, false);
    let ballot = addVote(undefined, r, a, votable);
    expect(ballot).toEqual({ round: r.id, votes: { [a]: 1 } });
    expect(addVote(ballot, r, a, votable)).toBeUndefined();
    ballot = addVote(ballot, r, b, votable);
    ballot = addVote(ballot, r, c, votable);
    expect(votesUsed(ballot, votable)).toBe(3);
  });

  it("refuses the fourth vote overall", () => {
    const r = round(3, true);
    let ballot: Ballot | undefined;
    for (let i = 0; i < 3; i++) ballot = addVote(ballot, r, a, votable);
    expect(ballot?.votes).toEqual({ [a]: 3 });
    expect(addVote(ballot, r, b, votable)).toBeUndefined();
  });

  it("refuses items that are not votable", () => {
    expect(addVote(undefined, round(3, true), newId(), votable)).toBeUndefined();
  });

  it("starts a fresh ballot when the stored one belongs to another round", () => {
    const old: Ballot = { round: newId(), votes: { [a]: 3 } };
    const r = round(3, false);
    expect(addVote(old, r, a, votable)).toEqual({ round: r.id, votes: { [a]: 1 } });
  });

  it("does not count votes on items that are gone", () => {
    const ballot: Ballot = { round: "r", votes: { [a]: 1, [b]: 2 } };
    expect(votesUsed(ballot, votable)).toBe(3);
    expect(votesUsed(ballot, new Set([a]))).toBe(1);
    expect(votesUsed(undefined, votable)).toBe(0);
  });

  it("removes one vote at a time", () => {
    const two: Ballot = { round: "r", votes: { [a]: 2 } };
    const one = removeVote(two, a);
    expect(one?.votes).toEqual({ [a]: 1 });
    expect(removeVote(one, a)?.votes).toEqual({});
    expect(removeVote(one, b)).toBeUndefined();
    expect(removeVote(undefined, a)).toBeUndefined();
  });
});

describe("tally", () => {
  const a = "00000000-0000-4000-8000-000000000001";
  const b = "00000000-0000-4000-8000-000000000002";
  const c = "00000000-0000-4000-8000-000000000003";
  const d = "00000000-0000-4000-8000-000000000004";
  const votable = new Set([a, b, c, d]);

  it("caps a ballot to the votes per person, in item-id order", () => {
    const r = round(3, true);
    expect(tally([{ round: r.id, votes: { [a]: 30 } }], r, votable)).toEqual({ [a]: 3 });
    expect(tally([{ round: r.id, votes: { [d]: 2, [a]: 2, [b]: 2 } }], r, votable)).toEqual({ [a]: 2, [b]: 1 });
  });

  it("counts one vote per item without stacking", () => {
    const r = round(3, false);
    expect(tally([{ round: r.id, votes: { [a]: 5, [b]: 1 } }], r, votable)).toEqual({ [a]: 1, [b]: 1 });
  });

  it("ignores other rounds and unknown items, sums ballots and omits zeros", () => {
    const r = round(3, true);
    const ballots: Ballot[] = [
      { round: r.id, votes: { [a]: 1, [b]: 2 } },
      { round: r.id, votes: { [a]: 1, [newId()]: 1 } },
      { round: newId(), votes: { [c]: 3 } },
      { round: r.id, votes: { [c]: 0 } },
    ];
    expect(tally(ballots, r, votable)).toEqual({ [a]: 2, [b]: 2 });
  });
});

describe("ranked", () => {
  it("drops deleted items and orders by votes, ties in board order", () => {
    const items = [sticky(), sticky(1), sticky(2), sticky(3)];
    const result: VoteResult = {
      round: newId(),
      endedAt: 2,
      totals: { [items[3].id]: 5, [items[1].id]: 2, [items[2].id]: 2, [newId()]: 9 },
    };
    expect(ranked(result, items)).toEqual([
      { id: items[3].id, votes: 5 },
      { id: items[1].id, votes: 2 },
      { id: items[2].id, votes: 2 },
    ]);
  });
});

describe("item ids that are also object property names", () => {
  const ids = ["constructor", "toString", "hasOwnProperty", "__proto__"];
  const items = ids.map((id) => ({ ...sticky(), id }) as Item);
  const votable = votableIds(items);
  const has = (counts: Record<string, number>, id: string): number | undefined => (Object.hasOwn(counts, id) ? counts[id] : undefined);

  it.each(ids)("counts votes on %s", (id) => {
    const r = round(3, true);
    let ballot = addVote(undefined, r, id, votable);
    ballot = addVote(ballot, r, id, votable);
    expect(has(ballot!.votes, id)).toBe(2);
    expect(votesUsed(ballot, votable)).toBe(2);
    expect(has(tally([ballot!], r, votable), id)).toBe(2);
    expect(ranked({ round: r.id, endedAt: 1, totals: tally([ballot!], r, votable) }, items)).toEqual([{ id, votes: 2 }]);
    const parsed = parseBallot(ballot);
    expect(has(parsed!.votes, id)).toBe(2);
    expect(Object.getPrototypeOf(parsed!.votes)).toBe(Object.prototype);
    const once = removeVote(ballot, id);
    expect(has(once!.votes, id)).toBe(1);
    const none = removeVote(once, id);
    expect(Object.keys(none!.votes)).toEqual([]);
    expect(removeVote(none, id)).toBeUndefined();
  });

  it("round-trips results through JSON", () => {
    const r = round(20, true);
    const ballot = ids.reduce<Ballot | undefined>((b, id) => addVote(b, r, id, votable), undefined);
    const totals = tally([ballot!], r, votable);
    const result: VoteResult = { round: r.id, endedAt: 1, totals };
    const parsed = parseResult(JSON.parse(JSON.stringify(result)));
    expect(parsed && Object.keys(parsed.totals).sort()).toEqual([...ids].sort());
    expect(ranked(parsed!, items).map((row) => row.id)).toEqual(ids);
    expect(parseBallot(JSON.parse(JSON.stringify(ballot)))?.votes).toBeDefined();
  });
});

describe("parsing untrusted data", () => {
  const id = newId();
  const other = newId();

  it("accepts a valid ballot", () => {
    expect(parseBallot({ round: id, votes: { [other]: 2 } })).toEqual({ round: id, votes: { [other]: 2 } });
  });

  it("accepts any valid item id, as imported boards use", () => {
    expect(parseBallot({ round: id, votes: { "note-1": 1, ["x".repeat(64)]: 2 } })?.votes).toEqual({ "note-1": 1, ["x".repeat(64)]: 2 });
    expect(parseResult({ round: id, endedAt: 1, scope: "frame-1", totals: { "note-1": 3 } })?.scope).toBe("frame-1");
  });

  it("rejects malformed ballots", () => {
    expect(parseBallot(undefined)).toBeUndefined();
    expect(parseBallot("x")).toBeUndefined();
    expect(parseBallot([])).toBeUndefined();
    expect(parseBallot(Object.create({ round: id, votes: {} }))).toBeUndefined();
    expect(parseBallot(JSON.parse('{"__proto__":{"round":"x"}}'))).toBeUndefined();
    expect(parseBallot({ round: id, votes: Object.create({ [other]: 1 }) })).toBeUndefined();
    expect(parseBallot({ round: id, votes: JSON.parse(`{"__proto__":{}}`) })).toBeUndefined();
    expect(parseBallot({ round: id, votes: { [other]: 1.5 } })).toBeUndefined();
    expect(parseBallot({ round: id, votes: { [other]: 0 } })).toBeUndefined();
    expect(parseBallot({ round: id, votes: { [other]: 21 } })).toBeUndefined();
    expect(parseBallot({ round: id, votes: { [""]: 1 } })).toBeUndefined();
    expect(parseBallot({ round: id, votes: { ["x".repeat(65)]: 1 } })).toBeUndefined();
    expect(parseBallot({ round: "nope", votes: {} })).toBeUndefined();
    const many = Object.fromEntries(Array.from({ length: 5001 }, () => [newId(), 1]));
    expect(parseBallot({ round: id, votes: many })).toBeUndefined();
  });

  it("parses rounds", () => {
    const valid = { id, startedAt: 5, votesPerPerson: 3, allowStacking: true, scope: other };
    expect(parseRound(valid)).toEqual(valid);
    expect(parseRound({ id, startedAt: 5, votesPerPerson: 3, allowStacking: false })).toEqual({
      id,
      startedAt: 5,
      votesPerPerson: 3,
      allowStacking: false,
    });
    expect(parseRound({ ...valid, id: undefined })).toBeUndefined();
    expect(parseRound({ ...valid, startedAt: "5" })).toBeUndefined();
    expect(parseRound({ ...valid, votesPerPerson: 0 })).toBeUndefined();
    expect(parseRound({ ...valid, votesPerPerson: 21 })).toBeUndefined();
    expect(parseRound({ ...valid, allowStacking: "yes" })).toBeUndefined();
    expect(parseRound({ ...valid, scope: 3 })).toBeUndefined();
    expect(parseRound(null)).toBeUndefined();
  });

  it("parses results", () => {
    const valid = { round: id, endedAt: 9, scope: other, totals: { [other]: 4 } };
    expect(parseResult(valid)).toEqual(valid);
    expect(parseResult({ round: id, endedAt: 9, totals: {} })).toEqual({ round: id, endedAt: 9, totals: {} });
    expect(parseResult({ ...valid, round: 1 })).toBeUndefined();
    expect(parseResult({ ...valid, endedAt: "9" })).toBeUndefined();
    expect(parseResult({ ...valid, totals: { [other]: -1 } })).toBeUndefined();
    expect(parseResult({ ...valid, totals: [] })).toBeUndefined();
    expect(parseResult({ ...valid, scope: 1 })).toBeUndefined();
  });
});

it("lets people vote on icons", () => {
  expect(isVotable({ id: "i", kind: "icon", x: 0, y: 0, w: 200, h: 100, path: "M0 0h20v10z", evenOddPath: "", vx: 5, vy: 6, vw: 20, vh: 10, color: "#000000" })).toBe(true);
});
