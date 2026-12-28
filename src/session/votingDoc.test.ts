import { describe, expect, it } from "vitest";
import { BoardDoc } from "../board/boardDoc";
import { createBoxItem, newId, type Item } from "../board/model";
import { Voting } from "./votingDoc";

const sticky = (text: string): Item => createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }, text);
const settings = { votesPerPerson: 3, allowStacking: true };
const setup = (items: Item[]) => {
  const board = BoardDoc.fromItems("Board", items);
  return { board, voting: new Voting(board) };
};

describe("Voting", () => {
  it("records votes and reports progress", () => {
    const [a] = [sticky("a")];
    const { voting } = setup([a]);
    voting.start(settings, 1);
    expect(voting.cast("v1", a.id)).toBe(true);
    expect(voting.cast("v1", a.id)).toBe(true);
    expect(voting.ballot("v1")?.votes).toEqual({ [a.id]: 2 });
    expect(voting.progress()).toEqual({ done: 0, voters: 1 });
    voting.cast("v1", a.id);
    expect(voting.progress()).toEqual({ done: 1, voters: 1 });
  });

  it("refuses votes on non-votable items and beyond the limit", () => {
    const a = sticky("a");
    const text = createBoxItem("text", { x: 0, y: 0, w: 100, h: 100 }, "t");
    const { voting } = setup([a, text]);
    voting.start({ votesPerPerson: 1, allowStacking: false }, 1);
    expect(voting.cast("v1", text.id)).toBe(false);
    expect(voting.ballot("v1")).toBeUndefined();
    expect(voting.cast("v1", a.id)).toBe(true);
    expect(voting.cast("v1", a.id)).toBe(false);
    expect(voting.ballot("v1")?.votes).toEqual({ [a.id]: 1 });
    expect(voting.retract("v1", a.id)).toBe(true);
    expect(voting.retract("v1", a.id)).toBe(false);
  });

  it("frees votes on deleted items and leaves them out of the result", () => {
    const [a, b] = [sticky("a"), sticky("b")];
    const { board, voting } = setup([a, b]);
    voting.start({ votesPerPerson: 1, allowStacking: false }, 1);
    voting.cast("v1", a.id);
    board.apply([b]);
    expect(voting.cast("v1", b.id)).toBe(true);
    expect(voting.end(2)?.totals).toEqual({ [b.id]: 1 });
  });

  it("ends a round into one result and removes ballots and round", () => {
    const [a, b] = [sticky("a"), sticky("b")];
    const { board, voting } = setup([a, b]);
    const round = voting.start(settings, 1);
    voting.cast("v1", a.id);
    voting.cast("v2", a.id);
    voting.cast("v2", b.id);
    const result = voting.end(5);
    expect(result).toEqual({ round: round.id, endedAt: 5, totals: { [a.id]: 2, [b.id]: 1 } });
    expect(voting.results).toEqual([result]);
    expect(voting.round).toBeUndefined();
    expect(board.doc.getMap("ballots").size).toBe(0);
    expect(voting.end(6)).toBeUndefined();
  });

  it("replaces an open round when starting another", () => {
    const a = sticky("a");
    const { board, voting } = setup([a]);
    voting.start(settings, 1);
    voting.cast("v1", a.id);
    const second = voting.start(settings, 2);
    expect(voting.round?.id).toBe(second.id);
    expect(voting.ballot("v1")).toBeUndefined();
    expect(board.doc.getMap("ballots").size).toBe(0);
  });

  it("sweeps orphan ballots of ended rounds on start and end", () => {
    const a = sticky("a");
    const { board, voting } = setup([a]);
    const ballots = board.doc.getMap("ballots");
    const orphan = { round: newId(), votes: { [a.id]: 1 } };
    ballots.set(`${orphan.round}:v9`, orphan);
    voting.start(settings, 1);
    expect(ballots.size).toBe(0);
    ballots.set(`${orphan.round}:v9`, orphan);
    voting.end(2);
    expect(ballots.size).toBe(0);
  });

  it("keeps one result when two moderators end the same round", () => {
    const a = sticky("a");
    const { board, voting } = setup([a]);
    voting.start(settings, 1);
    const copy = new BoardDoc(board.encode());
    const other = new Voting(copy);
    voting.end(5);
    other.end(6);
    board.merge(copy.encode());
    expect(voting.results).toHaveLength(1);
  });

  it("adds up votes of two voters on two copies without storing names", () => {
    const a = sticky("a");
    const { board, voting } = setup([a]);
    voting.start(settings, 1);
    const copy = new BoardDoc(board.encode());
    const other = new Voting(copy);
    const alice = newId();
    const bob = newId();
    voting.cast(alice, a.id);
    other.cast(bob, a.id);
    board.merge(copy.encode());
    expect(voting.progress().voters).toBe(2);
    expect(voting.end(2)?.totals).toEqual({ [a.id]: 2 });
  });

  it("ignores malformed ballots and rounds", () => {
    const a = sticky("a");
    const { board, voting } = setup([a]);
    const round = voting.start(settings, 1);
    board.doc.getMap("ballots").set(`${round.id}:evil`, { round: round.id, votes: { [a.id]: -4 } });
    board.doc.getMap("ballots").set(`${round.id}:junk`, "nope");
    expect(voting.progress()).toEqual({ done: 0, voters: 0 });
    expect(voting.end(2)?.totals).toEqual({});
    voting.start(settings, 3);
    board.doc.getMap("voting").set("round", { id: "x" });
    expect(voting.round).toBeUndefined();
  });

  it("is not part of undo", () => {
    const a = sticky("a");
    const { board, voting } = setup([a]);
    voting.start(settings, 1);
    voting.cast("v1", a.id);
    board.undoManager.undo();
    expect(voting.ballot("v1")?.votes).toEqual({ [a.id]: 1 });
  });

  it("deletes results and keeps at most 50", () => {
    const a = sticky("a");
    const { voting } = setup([a]);
    const ids: string[] = [];
    for (let i = 0; i < 51; i++) {
      ids.push(voting.start(settings, i).id);
      voting.cast("v1", a.id);
      voting.end(i + 1);
    }
    expect(voting.results).toHaveLength(50);
    expect(voting.results.some((r) => r.round === ids[0])).toBe(false);
    voting.deleteResult(ids[50]);
    expect(voting.results).toHaveLength(49);
  });

  it("notifies on local and remote changes until destroyed", () => {
    const a = sticky("a");
    const { board, voting } = setup([a]);
    let calls = 0;
    const off = voting.onChange(() => calls++);
    voting.start(settings, 1);
    expect(calls).toBe(1);
    const copy = new BoardDoc(board.encode());
    new Voting(copy).cast("v2", a.id);
    board.merge(copy.encode());
    expect(calls).toBe(2);
    board.apply([]);
    expect(calls).toBe(2);
    off();
    voting.cast("v1", a.id);
    expect(calls).toBe(2);
  });
});
