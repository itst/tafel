import { request } from "node:http";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { configOf, startRelay, type Relay } from "./relay";

let relay: Relay;

beforeEach(async () => {
  relay = await startRelay();
});

afterEach(async () => {
  await relay.stop();
});

describe("/config", () => {
  let dist: string;
  let withDist: Relay;

  beforeEach(async () => {
    dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    withDist = await startRelay({ distDir: dist });
  });

  afterEach(async () => {
    await withDist.stop();
    await rm(dist, { recursive: true, force: true });
  });

  const config = async (): Promise<Record<string, unknown>> =>
    (await fetch(`http://127.0.0.1:${withDist.port}/config`)).json() as Promise<Record<string, unknown>>;
  const writeVersion = (value: unknown): Promise<void> => writeFile(join(dist, "version.json"), JSON.stringify(value));

  it("reports the live build and its label", async () => {
    await writeVersion({ build: "0123456789ab", label: "0c6ee3e (main), deployed 2026-12-08 22:40 UTC" });
    expect(await config()).toMatchObject({ build: "0123456789ab", label: "0c6ee3e (main), deployed 2026-12-08 22:40 UTC" });
  });

  it("reads version.json on every request, without a restart", async () => {
    await writeVersion({ build: "0123456789ab" });
    expect((await config()).build).toBe("0123456789ab");
    await writeVersion({ build: "ba9876543210" });
    expect((await config()).build).toBe("ba9876543210");
  });

  it("omits both fields without version.json", async () => {
    const answer = await config();
    expect(answer).toHaveProperty("boardRetentionDays");
    expect(answer).not.toHaveProperty("build");
    expect(answer).not.toHaveProperty("label");
  });

  it("omits malformed values", async () => {
    await writeVersion({ build: "<script>", label: 3 });
    const answer = await config();
    expect(answer).not.toHaveProperty("build");
    expect(answer).not.toHaveProperty("label");
  });

  it("omits both fields when version.json is not JSON", async () => {
    await writeFile(join(dist, "version.json"), "{not json");
    expect(await config()).not.toHaveProperty("build");
  });
});

describe("the page", () => {
  let dist: string;
  let withPage: Relay;

  beforeEach(async () => {
    dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await writeFile(join(dist, "index.html"), "<p>first</p>");
    withPage = await startRelay({ distDir: dist });
  });

  afterEach(async () => {
    await withPage.stop();
    await rm(dist, { recursive: true, force: true });
  });

  const page = (known?: string, method = "GET"): Promise<Response> =>
    fetch(`http://127.0.0.1:${withPage.port}/`, { method, headers: known === undefined ? {} : { "if-none-match": known } });
  const etagOf = async (response: Promise<Response>): Promise<string> => (await response).headers.get("etag") ?? "";

  it("is not sent again to a browser that has it, also when a proxy compressed it", async () => {
    const etag = await etagOf(page());
    expect(etag).toMatch(/^"[\w-]+"$/);
    for (const known of [etag, `W/${etag}`, `"other", W/${etag}`, "*"]) {
      const again = await page(known);
      expect(again.status).toBe(304);
      expect(await again.text()).toBe("");
      expect(again.headers.get("etag")).toBe(etag);
      expect(again.headers.get("cache-control")).toBe("no-cache");
      expect(again.headers.get("content-security-policy")).toContain("default-src 'none'");
    }
    expect((await page(etag, "HEAD")).status).toBe(304);
  });

  it("is sent as soon as a new one is deployed, without a restart", async () => {
    const etag = await etagOf(page());
    await writeFile(join(dist, "index.html"), "<p>second</p>");
    const updated = await page(etag);
    expect(updated.status).toBe(200);
    expect(await updated.text()).toBe("<p>second</p>");
    expect(updated.headers.get("etag")).not.toBe(etag);
  });

  it("is sent again when only its security policy changed", async () => {
    const etag = await etagOf(page());
    const statusAt = (host: string): Promise<number | undefined> =>
      new Promise((done, fail) => {
        const headers = { host, "if-none-match": etag };
        request({ port: withPage.port, host: "127.0.0.1", headers }, (response) => done(response.resume().statusCode)).on("error", fail).end();
      });
    expect(await statusAt(`127.0.0.1:${withPage.port}`)).toBe(304);
    expect(await statusAt("tafel.example.com")).toBe(200);
  });
});

describe("the handwriting font", () => {
  const shipped = join(import.meta.dirname, "../public/handwriting");

  it("is served from the app's folder and reported apart from the operator's fonts", async () => {
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await cp(shipped, join(dist, "handwriting"), { recursive: true });
    await writeFile(join(dist, "index.html"), "<p>");
    const withFont = await startRelay({ distDir: dist });
    try {
      const answer = await configOf(withFont.port);
      expect(answer).not.toHaveProperty("fonts");
      const font = answer.handwriting as Record<string, string>;
      expect(Object.keys(font)).toEqual(["name", "regular", "bold"]);
      const response = await fetch(`http://127.0.0.1:${withFont.port}/fonts/${font.bold}`);
      expect(Buffer.from(await response.arrayBuffer())).toEqual(await readFile(join(shipped, "bold.woff2")));
      expect((await fetch(`http://127.0.0.1:${withFont.port}/`)).headers.get("content-security-policy")).toContain("font-src 'self'");
      expect(withFont.output()).not.toContain("font");
    } finally {
      await withFont.stop();
      await rm(dist, { recursive: true, force: true });
    }
  });

  it("comes with its license", async () => {
    expect(await readFile(join(shipped, "OFL.txt"), "utf8")).toContain("SIL OPEN FONT LICENSE Version 1.1");
  });

  it("is not reported by a relay whose app folder has none", async () => {
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await writeFile(join(dist, "index.html"), "<p>");
    const without = await startRelay({ distDir: dist });
    try {
      expect(await configOf(without.port)).not.toHaveProperty("handwriting");
      expect((await fetch(`http://127.0.0.1:${without.port}/`)).headers.get("content-security-policy")).not.toContain("font-src");
    } finally {
      await without.stop();
      await rm(dist, { recursive: true, force: true });
    }
  });
});

describe("the operator's fonts", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "tafel fonts "));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));
  const add = async (font: string, ...files: string[]): Promise<void> => {
    await mkdir(join(dir, font));
    for (const file of files) await writeFile(join(dir, font, file), `${font} ${file}`);
  };
  type Fonts = { fonts?: Record<string, string>[] };

  it("offers each folder as a font, whatever its name, and serves its files under addresses without names", async () => {
    await add("Company Sans", "regular.woff2", "bold.woff2", "italic.ttf", "bold-italic.otf", "LICENSE.txt", ".DS_Store");
    await add("Größe & \"Co\"; x", "Regular.WOFF2");
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await writeFile(join(dist, "index.html"), "<p>");
    const withFonts = await startRelay({ distDir: dist, env: { FONTS_DIR: dir } });
    try {
      const { fonts } = (await configOf(withFonts.port)) as Fonts;
      expect(fonts!.map((font) => font.name)).toEqual(["Company Sans", "Größe & \"Co\"; x"]);
      expect(Object.keys(fonts![0])).toEqual(["name", "regular", "bold", "italic", "bold-italic"]);
      expect(Object.keys(fonts![1])).toEqual(["name", "regular"]);
      expect(fonts![0].bold).toMatch(/^[0-9a-f]{16}\.woff2$/);
      const response = await fetch(`http://127.0.0.1:${withFonts.port}/tafel/fonts/${fonts![0].bold}`);
      expect(response.headers.get("content-type")).toBe("font/woff2");
      expect(response.headers.get("cache-control")).toContain("immutable");
      expect(await response.text()).toBe("Company Sans bold.woff2");
      const page = await fetch(`http://127.0.0.1:${withFonts.port}/`);
      expect(page.headers.get("content-security-policy")).toContain("font-src 'self'");
      expect(withFonts.output()).toContain('ignored "LICENSE.txt"');
      expect(withFonts.output()).not.toContain("DS_Store");
    } finally {
      await withFonts.stop();
      await rm(dist, { recursive: true, force: true });
    }
  });

  it("serves nothing but the fonts it found", async () => {
    await add("A", "regular.woff2", "notes.txt");
    const withFonts = await startRelay({ env: { FONTS_DIR: dir } });
    try {
      for (const path of ["A/regular.woff2", "A/notes.txt", "0123456789abcdef.woff2", "..%2fA%2fregular.woff2", "constructor"])
        expect((await fetch(`http://127.0.0.1:${withFonts.port}/fonts/${path}`)).status).toBe(404);
    } finally {
      await withFonts.stop();
    }
  });

  it("leaves out fonts named like a built-in one or without a regular style, and says so", async () => {
    for (const name of ["Standard", "serif", "Handwriting", "MONO"]) await add(name, "regular.woff2");
    await add("Only Bold", "bold.woff2");
    await add("Good", "regular.woff2");
    const withFonts = await startRelay({ env: { FONTS_DIR: dir } });
    try {
      expect(((await configOf(withFonts.port)) as Fonts).fonts!.map((font) => font.name)).toEqual(["Good"]);
      for (const name of ["Standard", "serif", "Handwriting", "MONO", "Only Bold"]) expect(withFonts.output()).toContain(`font "${name}" left out`);
    } finally {
      await withFonts.stop();
    }
  });

  it("says nothing of fonts without FONTS_DIR, and refuses to start if it cannot be read", async () => {
    expect(await configOf(relay.port)).not.toHaveProperty("fonts");
    await expect(startRelay({ env: { FONTS_DIR: join(dir, "missing") } })).rejects.toThrow("FONTS_DIR");
  });
});

describe("the operator's notice", () => {
  it("reports NOTICE, trimmed, in /config", async () => {
    const withNotice = await startRelay({ env: { NOTICE: "  Internal use only  " } });
    try {
      expect(await configOf(withNotice.port)).toMatchObject({ notice: "Internal use only" });
    } finally {
      await withNotice.stop();
    }
  });

  it("has no notice field without NOTICE, or with a blank one", async () => {
    expect(await configOf(relay.port)).not.toHaveProperty("notice");
    const blank = await startRelay({ env: { NOTICE: "   " } });
    try {
      expect(await configOf(blank.port)).not.toHaveProperty("notice");
    } finally {
      await blank.stop();
    }
  });

  it("refuses to start with a notice longer than 300 characters", async () => {
    await expect(startRelay({ env: { NOTICE: "x".repeat(301) } })).rejects.toThrow("NOTICE must be at most 300 characters");
  });
});

describe("a relay that moved", () => {
  const movedTo = "https://new.example/app/";
  const configAt = async (port: number, host: string): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      request({ host: "127.0.0.1", port, path: "/config", headers: { host } }, (response) => {
        let body = "";
        response.on("data", (chunk: Buffer) => (body += chunk.toString()));
        response.on("end", () => resolve(JSON.parse(body) as Record<string, unknown>));
      })
        .on("error", reject)
        .end();
    });

  it("reports MOVED_TO to those who come by another address, not to those already at the new one", async () => {
    const moved = await startRelay({ env: { MOVED_TO: movedTo } });
    try {
      expect(await configAt(moved.port, "old.example")).toMatchObject({ movedTo });
      expect(await configAt(moved.port, "new.example")).not.toHaveProperty("movedTo");
      expect(await configAt(moved.port, "New.Example")).not.toHaveProperty("movedTo");
    } finally {
      await moved.stop();
    }
  });

  it("has no movedTo field without MOVED_TO", async () => {
    expect(await configOf(relay.port)).not.toHaveProperty("movedTo");
  });

  it("refuses to start when MOVED_TO is not a web address", async () => {
    for (const value of ["new.example", "javascript:alert(1)"]) {
      await expect(startRelay({ env: { MOVED_TO: value } })).rejects.toThrow("MOVED_TO must be");
    }
  });
});

describe("a relay with a privacy policy", () => {
  const privacyUrl = "https://example.org/privacy.html";

  it("reports PRIVACY_URL", async () => {
    const withPolicy = await startRelay({ env: { PRIVACY_URL: privacyUrl } });
    try {
      expect(await configOf(withPolicy.port)).toMatchObject({ privacyUrl });
    } finally {
      await withPolicy.stop();
    }
  });

  it("has no privacyUrl field without PRIVACY_URL", async () => {
    expect(await configOf(relay.port)).not.toHaveProperty("privacyUrl");
  });

  it("refuses to start when PRIVACY_URL is not a web address", async () => {
    for (const value of ["example.org/privacy.html", "javascript:alert(1)"]) {
      await expect(startRelay({ env: { PRIVACY_URL: value } })).rejects.toThrow("PRIVACY_URL must be");
    }
  });
});

describe("app files", () => {
  let dist: string;
  let withDist: Relay;

  beforeEach(async () => {
    dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await writeFile(join(dist, "manifest.webmanifest"), '{"name":"Tafel"}');
    await writeFile(join(dist, "icon-512.png"), "png");
    withDist = await startRelay({ distDir: dist });
  });

  afterEach(async () => {
    await withDist.stop();
    await rm(dist, { recursive: true, force: true });
  });

  it("serves the web app manifest and its icons, also below a path prefix", async () => {
    for (const path of ["/manifest.webmanifest", "/mobile/manifest.webmanifest"]) {
      const response = await fetch(`http://127.0.0.1:${withDist.port}${path}`);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/manifest+json");
      expect(await response.json()).toEqual({ name: "Tafel" });
    }
    const icon = await fetch(`http://127.0.0.1:${withDist.port}/mobile/icon-512.png`);
    expect(icon.headers.get("content-type")).toBe("image/png");
  });
});

describe("HEAD requests", () => {
  it("answers like GET without a body, for the page, the config and app files", async () => {
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    await writeFile(join(dist, "index.html"), "<!doctype html><title>Tafel</title>");
    await writeFile(join(dist, "icon-512.png"), "png");
    const withDist = await startRelay({ distDir: dist });
    try {
      for (const path of ["/", "/config", "/icon-512.png"]) {
        const head = await fetch(`http://127.0.0.1:${withDist.port}${path}`, { method: "HEAD" });
        const get = await fetch(`http://127.0.0.1:${withDist.port}${path}`);
        expect(head.status).toBe(200);
        expect(head.headers.get("content-type")).toBe(get.headers.get("content-type"));
        expect(await head.text()).toBe("");
      }
      expect((await fetch(`http://127.0.0.1:${withDist.port}/`, { method: "POST" })).status).toBe(404);
    } finally {
      await withDist.stop();
      await rm(dist, { recursive: true, force: true });
    }
  });
});

describe("a request that fails", () => {
  it("is logged without the id of a draft in its address", async () => {
    const dist = await mkdtemp(join(tmpdir(), "tafel-dist-"));
    const bare = await startRelay({ distDir: dist });
    try {
      const response = await fetch(`http://127.0.0.1:${bare.port}/drafts/0123456789abcdef/?also=secret`);
      expect(response.status).toBe(500);
      await expect.poll(() => bare.output()).toContain("/drafts/…");
      expect(bare.output()).not.toContain("0123456789abcdef");
      expect(bare.output()).not.toContain("secret");
    } finally {
      await bare.stop();
      await rm(dist, { recursive: true, force: true });
    }
  });
});
