import { describe, expect, it } from "vitest";
import { chooseOpening, type Copy } from "./drafts";

const copy = (id: string, revision: number, more: Partial<Copy> = {}): Copy => ({ id, updatedAt: 5, shared: false, draft: { id: "d", revision, openedAt: 5 }, ...more });

describe("which board a draft link opens", () => {
  it.each<[string, Copy[], number | undefined, ReturnType<typeof chooseOpening>]>([
    ["no copy", [], 1, { create: true }],
    ["the draft has not changed", [copy("a", 1)], 1, { open: "a" }],
    ["a changed copy, the draft has not changed", [copy("a", 1, { updatedAt: 9 })], 1, { open: "a" }],
    ["an unchanged copy, the draft is newer", [copy("a", 1)], 2, { create: true, replace: "a" }],
    ["a changed copy, the draft is newer", [copy("a", 1, { updatedAt: 9 })], 2, { create: true }],
    ["a shared copy, the draft is newer", [copy("a", 1, { shared: true })], 2, { create: true }],
    ["a changed and an unchanged copy, the draft is newer", [copy("a", 1, { updatedAt: 9 }), copy("b", 2)], 3, { create: true, replace: "b" }],
    ["a copy, the draft has expired", [copy("a", 1)], undefined, { open: "a" }],
    ["no copy, the draft has expired", [], undefined, { expired: true }],
    ["two copies, the draft has expired", [copy("a", 1), copy("b", 2)], undefined, { open: "b" }],
    ["two copies of the same draft", [copy("a", 1), copy("b", 1, { updatedAt: 9 })], 1, { open: "b" }],
  ])("%s", (_, copies, revision, expected) => expect(chooseOpening(copies, revision)).toEqual(expected));
});
