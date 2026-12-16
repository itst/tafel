import { expect, test } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { readRelease } from "../test/release";
import { addressOf, storedItems, visit } from "./board";

/** The browser's side of `test/release.test.ts`: the database, its records and the file that release 1.0.0 left behind. */
const release = readRelease("1.0.0");
const [shared, kept] = release.boards;

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
  await writeFile(join(relay.dataDir, `${shared.id}.json`), JSON.stringify({ ...release.relay.meta, createdAt: Date.now() }));
  await writeFile(join(relay.dataDir, `${shared.id}.log`), release.relay.log);
});
test.afterAll(async () => {
  await relay.stop();
});

test("opens the boards a browser kept from 1.0.0, on the last one, and goes online on the shared one", async ({ page }) => {
  await page.goto(`${addressOf(relay)}favicon.svg`);
  await page.evaluate(async ({ boards, key, verifier, lastBoard }) => {
    const bytes = (base64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const keys = { key: await crypto.subtle.importKey("raw", bytes(key), "AES-GCM", false, ["encrypt", "decrypt"]), verifier: bytes(verifier) };
    const opening = indexedDB.open("tafel", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("boards", { keyPath: "id" });
    await new Promise((done, fail) => {
      opening.onerror = fail;
      opening.onsuccess = () => {
        const writing = opening.result.transaction("boards", "readwrite");
        boards.forEach((board, index) => writing.objectStore("boards").put({ ...board, state: bytes(board.state), ...(index === 0 ? { keys } : {}) }));
        writing.oncomplete = done;
        writing.onerror = fail;
      };
    });
    opening.result.close();
    localStorage.setItem("tafel:last-board", lastBoard);
  }, release);

  await visit(page, addressOf(relay));
  await expect(page.locator("#board-title")).toContainText(kept.name);
  await expect(page.locator(".sticky .label")).toContainText("from 1.0.0 🎉");
  await page.locator("#boards-button").click();
  await expect(page.locator("#board-list [data-board]")).toHaveCount(2);
  await page.locator("#board-list [data-board]", { hasText: shared.name }).click();
  await expect(page.locator("#board-title")).toContainText(shared.name);
  await expect(page.locator('#sync-status[data-status="online"]')).toBeVisible();
  await expect(page.locator(".item.sticky")).toHaveAttribute("transform", /translate\(40 80\)/);
});

test("imports a board exported from 1.0.0 with everything on it", async ({ page }) => {
  await visit(page, addressOf(relay));
  await page.locator("#import-input").setInputFiles({ name: "board.tafel.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(release.exported)) });
  await expect(page.locator("#board-title")).toContainText(release.exported.name);
  const withoutPixels = (items: object[]): object[] => items.map((item) => ({ ...item, ...("src" in item ? { src: "an image" } : {}) }));
  await expect.poll(async () => withoutPixels(await storedItems(page))).toEqual(withoutPixels(release.exported.items));
});
