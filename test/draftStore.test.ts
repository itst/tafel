import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CheckedBoard } from "../server/boardChecks.ts";
import { openDraftStore, type DraftStore } from "../server/draftStore.ts";
import { draftHash, newDraftRef, openDraft, parseDraftLink, sealDraft, type Draft, type DraftRef } from "../shared/drafts.ts";

const HOUR = 60 * 60 * 1000;
const note = (id: string, x: number) => ({ id, kind: "sticky" as const, x, y: 0, w: 160, h: 160, text: "Secret plan", color: "#fff176", fontSize: 18 });
const board: CheckedBoard = { name: "Launch", items: [note("a", 0)] };

let dir: string;
let now: number;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tafel-drafts-"));
  now = Date.now();
});
afterEach(() => rm(dir, { recursive: true, force: true }));

type Options = Parameters<typeof openDraftStore>[0];
const open = (options: Partial<Options> = {}): Promise<DraftStore> => openDraftStore({ dir, hasRoom: () => true, now: () => now, ...options });
async function created(store: DraftStore): Promise<DraftRef> {
  const ref = await store.create(board);
  if (ref === "full") throw new Error("full");
  return ref;
}
const wrongKey = (ref: DraftRef): DraftRef => ({ id: ref.id, key: newDraftRef().key });

describe("draft store", () => {
  it("gives back what was stored, with revision 1", async () => {
    const store = await open();
    expect(await store.read(await created(store))).toEqual({ format: "tafel", version: 1, ...board, revision: 1 });
  });

  it("keeps id and key through a change and counts the revision up", async () => {
    const store = await open();
    const ref = await created(store);
    expect(await store.change(ref, { add: [note("b", 400)] })).toMatchObject({ warnings: [] });
    const draft = await store.read(ref);
    expect(draft?.revision).toBe(2);
    expect(draft?.items.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("stores neither the key nor any text readably", async () => {
    const store = await open();
    const ref = await created(store);
    const files = await readdir(dir);
    expect(files).toEqual([ref.id]);
    const content = await readFile(join(dir, files[0]));
    for (const secret of ["Secret plan", "Launch", ref.key]) expect(content.includes(secret)).toBe(false);
    expect(content.includes(Buffer.from(ref.key, "base64url"))).toBe(false);
  });

  it("treats a wrong key like a missing draft", async () => {
    const store = await open();
    const ref = await created(store);
    const before = await readFile(join(dir, ref.id));
    expect(await store.read(wrongKey(ref))).toBeUndefined();
    expect(await store.change(wrongKey(ref), { name: "Other" })).toBe("missing");
    expect(await readFile(join(dir, ref.id))).toEqual(before);
    expect(await store.change(newDraftRef(), { name: "Other" })).toBe("missing");
  });

  it("does not store a change that has errors", async () => {
    const store = await open();
    const ref = await created(store);
    expect(await store.change(ref, { remove: ["x"] })).toHaveProperty("errors");
    expect((await store.read(ref))?.revision).toBe(1);
  });

  it("applies two changes sent at once one after the other", async () => {
    const store = await open();
    const ref = await created(store);
    await Promise.all([store.change(ref, { add: [note("b", 400)] }), store.change(ref, { add: [note("c", 800)] })]);
    const draft = await store.read(ref);
    expect(draft?.revision).toBe(3);
    expect(draft?.items.map((item) => item.id)).toEqual(["a", "b", "c"]);
  });

  it("expires 24 hours after the last change, not after creation", async () => {
    const store = await open();
    const ref = await created(store);
    now += 20 * HOUR;
    await store.change(ref, { name: "Later" });
    now += 23 * HOUR;
    expect((await store.read(ref))?.name).toBe("Later");
    now += 2 * HOUR;
    expect(await store.read(ref)).toBeUndefined();
  });

  it("does not hand out an expired draft before prune ran, and prune deletes it", async () => {
    const store = await open();
    const old = await created(store);
    now += 25 * HOUR;
    const fresh = await created(store);
    expect(await store.sealed(old.id)).toBeUndefined();
    expect(await store.change(old, { name: "Back" })).toBe("missing");
    expect(await readdir(dir)).toHaveLength(2);
    await store.prune();
    expect(await readdir(dir)).toEqual([fresh.id]);
  });

  it("answers full at maxDrafts, at maxPerHour and without room", async () => {
    const few = await open({ maxDrafts: 1 });
    await created(few);
    expect(await few.create(board)).toBe("full");
    const slow = await open({ maxPerHour: 2 });
    await created(slow);
    await created(slow);
    expect(await slow.create(board)).toBe("full");
    now += HOUR + 1;
    expect(await slow.create(board)).not.toBe("full");
    let room = true;
    const tight = await open({ hasRoom: () => room });
    const ref = await created(tight);
    room = false;
    expect(await tight.create(board)).toBe("full");
    expect(await tight.change(ref, { name: "New" })).toBe("full");
  });

  it("does not exceed maxDrafts when many are created at once", async () => {
    const store = await open({ maxDrafts: 3 });
    const results = await Promise.all(Array.from({ length: 8 }, () => store.create(board)));
    expect(results.filter((result) => result !== "full")).toHaveLength(3);
  });

  it("has room again after drafts expired", async () => {
    const store = await open({ maxDrafts: 1 });
    await created(store);
    now += 25 * HOUR;
    expect(await store.create(board)).not.toBe("full");
  });

  it("finds its drafts again after a restart, and ignores and removes .tmp files", async () => {
    const ref = await created(await open());
    await writeFile(join(dir, `${ref.id}.tmp`), "half");
    const store = await open({ maxDrafts: 1 });
    expect(await readdir(dir)).toEqual([ref.id]);
    expect((await store.read(ref))?.name).toBe("Launch");
    expect(await store.create(board)).toBe("full");
  });

  it("reads no file outside its folder", async () => {
    const store = await open();
    const { key } = await created(store);
    for (const id of ["../x", "a/b", "", "__proto__"]) {
      expect(await store.sealed(id)).toBeUndefined();
      expect(await store.read({ id, key })).toBeUndefined();
    }
  });
});

describe("draft links", () => {
  const ref = newDraftRef();
  const link = `https://example.org/tafel/${draftHash(ref)}`;

  it("reads a whole link, only its hash, and one with spaces around it", () => {
    for (const text of [link, draftHash(ref), ` ${link}\n`]) expect(parseDraftLink(text)).toEqual(ref);
  });

  it.each(["", "#draft=", "#draft=abc.def", `#board=${ref.id}`, link.slice(0, -5), `${link}x`])("parses no draft from %j", (text) => {
    expect(parseDraftLink(text)).toBeUndefined();
  });

  it("opens only what was sealed with the same key and not damaged", async () => {
    const draft: Draft = { format: "tafel", version: 1, ...board, revision: 1 };
    const sealed = await sealDraft(draft, ref.key);
    expect(await openDraft(sealed, ref.key)).toEqual(draft);
    expect(await openDraft(sealed, newDraftRef().key)).toBeUndefined();
    const damaged = sealed.slice();
    damaged[20] ^= 1;
    expect(await openDraft(damaged, ref.key)).toBeUndefined();
    expect(await openDraft(new Uint8Array(3), ref.key)).toBeUndefined();
  });
});
