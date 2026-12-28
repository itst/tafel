import { describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import { deriveKeys } from "./crypto";
import { isCompactor, parseServerConfig, shouldCompact, SyncClient } from "./sync";

describe("shouldCompact", () => {
  it("waits for more than 200 entries", () => {
    expect(shouldCompact({ entries: 200, bytes: 1_000_000 }, 10)).toBe(false);
    expect(shouldCompact({ entries: 201, bytes: 1_000_000 }, 10)).toBe(true);
  });

  it("waits until the log outweighs the snapshot that would replace it", () => {
    expect(shouldCompact({ entries: 500, bytes: 40_000 }, 50_000_000)).toBe(false);
    expect(shouldCompact({ entries: 500, bytes: 50_000_000 }, 50_000_000)).toBe(true);
  });

  it("compacts a very long log even when the snapshot is larger", () => {
    expect(shouldCompact({ entries: 10_001, bytes: 1_000 }, 50_000_000)).toBe(true);
  });
});

describe("isCompactor", () => {
  it("picks the client with the lowest id", () => {
    expect(isCompactor(3, [7, 3, 12])).toBe(true);
    expect(isCompactor(7, [7, 3, 12])).toBe(false);
  });

  it("is true for a client alone on the board", () => {
    expect(isCompactor(7, [7])).toBe(true);
    expect(isCompactor(7, [])).toBe(true);
  });
});

describe("parseServerConfig", () => {
  it("reads the live build and trims its label", () => {
    expect(parseServerConfig({ build: "0123456789ab", label: "  x  " })).toEqual({ build: "0123456789ab", label: "x" });
  });

  it("keeps a notice as trimmed text of at most 300 characters and drops other types", () => {
    expect(parseServerConfig({ notice: "  <b>Hi</b>  " }).notice).toBe("<b>Hi</b>");
    expect(parseServerConfig({ notice: "x".repeat(400) }).notice).toHaveLength(300);
    expect(parseServerConfig({ notice: 5 }).notice).toBeUndefined();
    expect(parseServerConfig({ notice: "   " })).not.toHaveProperty("notice");
  });

  it("keeps the new address of a relay that moved only if it is a web address", () => {
    expect(parseServerConfig({ movedTo: "https://new.example/app/" }).movedTo).toBe("https://new.example/app/");
    for (const movedTo of ["javascript:alert(1)", "new.example", 5, null]) expect(parseServerConfig({ movedTo })).not.toHaveProperty("movedTo");
  });

  it("keeps the address of the privacy policy only if it is a web address", () => {
    expect(parseServerConfig({ privacyUrl: "https://example.org/privacy.html" }).privacyUrl).toBe("https://example.org/privacy.html");
    for (const privacyUrl of ["javascript:alert(1)", "example.org", 5, null]) expect(parseServerConfig({ privacyUrl })).not.toHaveProperty("privacyUrl");
  });

  it("keeps fonts with a name and files named as the relay names them", () => {
    const file = "0123456789abcdef.woff2";
    const good = { name: 'A "b"', regular: file, bold: "fedcba9876543210.ttf" };
    expect(parseServerConfig({ fonts: [good] }).fonts).toEqual([good]);
    expect(parseServerConfig({ fonts: [{ ...good, italic: "../../x.woff2", more: 1 }, { name: "B" }, { name: "", regular: file }, { name: 3, regular: file }, null] }).fonts).toEqual([good]);
    expect(parseServerConfig({ handwriting: good }).handwriting).toEqual(good);
    for (const handwriting of [undefined, null, "x", { name: "B" }]) expect(parseServerConfig({ handwriting })).not.toHaveProperty("handwriting");
    for (const fonts of [undefined, "x", [], [null]]) expect(parseServerConfig({ fonts })).not.toHaveProperty("fonts");
  });

  it("drops malformed build ids and labels", () => {
    const config = parseServerConfig({ build: "<script>", label: 3 });
    expect(config).not.toHaveProperty("build");
    expect(config).not.toHaveProperty("label");
    expect(parseServerConfig({ label: "   " })).not.toHaveProperty("label");
  });

  it("keeps reading the existing fields", () => {
    expect(parseServerConfig({ createTokenRequired: true, boardRetentionDays: 7 })).toEqual({
      createTokenRequired: true,
      boardRetentionDays: 7,
    });
    expect(parseServerConfig({ createTokenRequired: "yes", boardRetentionDays: 1.5 })).toEqual({});
    expect(parseServerConfig(null)).toEqual({});
  });
});

describe("deletion acknowledgement", () => {
  it.each([{ message: "missing", confirmed: false }, { message: "deleted", confirmed: true }])(
    "treats $message as deletion confirmation: $confirmed",
    async ({ message, confirmed }) => {
      let socket!: FakeSocket;
      class FakeSocket {
        static readonly OPEN = 1;
        readyState = FakeSocket.OPEN;
        onmessage?: (event: { data: string }) => void;
        onclose?: () => void;
        constructor() { socket = this; }
        send(): void {}
        close(): void {
          this.readyState = 3;
          this.onclose?.();
        }
        receive(data: object): void { this.onmessage?.({ data: JSON.stringify(data) }); }
      }
      vi.stubGlobal("location", new URL("https://tafel.example/"));
      vi.stubGlobal("WebSocket", FakeSocket);
      const doc = new Y.Doc();
      const awareness = new Awareness(doc);
      const id = crypto.randomUUID();
      const keys = await deriveKeys("correct horse battery", id);
      const client = new SyncClient(id, doc, awareness, keys, undefined, () => undefined);
      try {
        socket.receive({ t: "welcome", entries: [], awareness: [] });
        await client.ready;
        const deletion = client.deleteBoard();
        socket.receive({ t: message });
        if (message === "deleted") socket.receive({ t: "missing" });
        socket.close();
        expect(await deletion).toBe(confirmed);
      } finally {
        client.destroy();
        awareness.destroy();
        doc.destroy();
        vi.unstubAllGlobals();
      }
    },
  );
});
