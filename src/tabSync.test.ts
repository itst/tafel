import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { TAB_ORIGIN, TabSync } from "./tabSync";

const open: TabSync[] = [];

function tab(board: string, doc = new Y.Doc()): { doc: Y.Doc; sync: TabSync } {
  const sync = new TabSync(board, doc);
  open.push(sync);
  return { doc, sync };
}

afterEach(() => {
  for (const sync of open.splice(0)) sync.destroy();
});

const text = (doc: Y.Doc): string => doc.getText("t").toString();

describe("TabSync", () => {
  it("delivers edits to the same board in another tab", async () => {
    const a = tab("board-1");
    const b = tab("board-1");
    a.doc.getText("t").insert(0, "hello");
    await vi.waitFor(() => expect(text(b.doc)).toBe("hello"));
  });

  it("ignores tabs showing other boards", async () => {
    const a = tab("board-1");
    const other = tab("board-2");
    const b = tab("board-1");
    a.doc.getText("t").insert(0, "hello");
    await vi.waitFor(() => expect(text(b.doc)).toBe("hello"));
    expect(text(other.doc)).toBe("");
  });

  it("exchanges state with tabs already open when a tab opens", async () => {
    const a = tab("board-1");
    a.doc.getText("t").insert(0, "older");
    const stale = new Y.Doc();
    stale.getText("u").insert(0, "offline");
    const b = tab("board-1", stale);
    await vi.waitFor(() => expect(text(b.doc)).toBe("older"));
    await vi.waitFor(() => expect(a.doc.getText("u").toString()).toBe("offline"));
  });

  it("applies other tabs' changes with TAB_ORIGIN and does not echo them", async () => {
    const a = tab("board-1");
    const b = tab("board-1");
    const origins: unknown[] = [];
    await new Promise((done) => setTimeout(done, 50));
    b.doc.on("update", (_update: Uint8Array, origin: unknown) => origins.push(origin));
    let echoes = 0;
    const spy = new BroadcastChannel("tafel:board:board-1");
    spy.onmessage = () => echoes++;
    a.doc.getText("t").insert(0, "x");
    await vi.waitFor(() => expect(text(b.doc)).toBe("x"));
    await new Promise((done) => setTimeout(done, 50));
    expect(origins).toEqual([TAB_ORIGIN]);
    expect(echoes).toBe(1);
    spy.close();
  });

  it("stops after destroy", async () => {
    const a = tab("board-1");
    const b = tab("board-1");
    b.sync.destroy();
    a.doc.getText("t").insert(0, "late");
    await new Promise((done) => setTimeout(done, 50));
    expect(text(b.doc)).toBe("");
  });
});
