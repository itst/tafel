import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addressOf, visit } from "./board";

const server = resolve(import.meta.dirname, "../dist/server.js");
const PRIVACY_URL = "https://example.org/privacy.html";
let plain: Relay;
let withPolicy: Relay;

test.beforeAll(async () => {
  plain = await startRelay({ server });
  withPolicy = await startRelay({ server, env: { PRIVACY_URL } });
});
test.afterAll(async () => {
  await withPolicy.stop();
  await plain.stop();
});

/** Opens Tafel and waits until it knows the relay's settings. */
async function visitConfigured(page: Page, address: string): Promise<void> {
  const config = page.waitForResponse((response) => response.url().endsWith("/config"));
  await visit(page, address);
  await (await config).finished();
}

/** Opens the help, both steps of Share and, as a guest, Join on `relay`, and calls `check` with each of them. */
async function inEachDialog(page: Page, guest: Page, relay: Relay, check: (dialog: Locator) => Promise<void>): Promise<void> {
  await visitConfigured(page, addressOf(relay));
  await page.locator("#help-button").click();
  await page.locator('#help-menu [data-action="help"]').click();
  await expect(page.locator("#help-dialog")).toBeVisible();
  await check(page.locator("#help-dialog"));
  await page.keyboard.press("Escape");

  await page.locator("#share-button").click();
  const setup = page.locator('#share-dialog [data-step="setup"]');
  const link = page.locator('#share-dialog [data-step="link"]');
  await expect(setup.locator('[name="name"]')).toBeFocused();
  await check(setup);
  await setup.locator('[name="name"]').fill("Ada");
  await setup.locator('[name="password"]').fill("a long enough password");
  await setup.locator('button[value="share"]').click();
  await expect(link).toBeVisible();
  await check(link);

  await visitConfigured(guest, await link.locator('[name="link"]').inputValue());
  await expect(guest.locator('#join-dialog [name="name"]')).toBeFocused();
  await check(guest.locator("#join-dialog"));
}

test("links to the relay's privacy policy in the help, Share and Join dialogs", async ({ page, browser }) => {
  const guest = await browser.newPage();
  await inEachDialog(page, guest, withPolicy, async (dialog) => {
    const policy = dialog.getByRole("link", { name: "Privacy policy" });
    await expect(policy).toBeVisible();
    await expect(policy).toHaveAttribute("href", PRIVACY_URL);
    await expect(policy).toHaveAttribute("target", "_blank");
  });
  await guest.close();
});

test("says nothing about a privacy policy on a relay without one", async ({ page, browser }) => {
  const guest = await browser.newPage();
  await inEachDialog(page, guest, plain, async (dialog) => {
    await expect(dialog.getByText("Privacy policy")).toBeHidden();
  });
  await guest.close();
});
