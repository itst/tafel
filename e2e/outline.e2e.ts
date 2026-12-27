import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { exported, openBoard, phone, reloadOnceStored } from "./board";

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});

test("sets the outline of a shape and a frame, keeps it after a reload and exports it", async ({ page }) => {
  await openBoard(page, relay);
  await page.keyboard.press("f");
  await page.mouse.move(300, 250);
  await page.mouse.down();
  await page.mouse.move(700, 600, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.keyboard.press("r");
  await page.mouse.click(1000, 420);
  await page.keyboard.press("Escape");
  const body = page.locator(".shape-body");
  const frame = page.locator(".frame-body");
  await expect(body).toHaveAttribute("stroke-width", "1.5");
  await page.locator("#outline-toggle").click();
  await page.locator('[data-line-width="6"]').click();
  await page.locator('[data-dashed="true"]').click();
  await page.locator('.outline-colors [data-color="#e53935"]').click();
  await expect(page.locator('[data-line-width="6"]')).toHaveAttribute("aria-pressed", "true");
  await expect(body).toHaveCSS("stroke", "rgb(229, 57, 53)");
  await expect(body).toHaveCSS("stroke-width", "6px");
  await expect(body).toHaveCSS("stroke-dasharray", "18px, 12px");
  await expect(frame).toHaveAttribute("stroke-width", "1.5");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator(".outline-panel")).toBeHidden();
  await frame.click({ position: { x: 30, y: 30 } });
  await page.locator("#outline-toggle").click();
  await page.locator('[data-line-width="0"]').click();
  await expect(frame).toHaveCSS("stroke", "none");
  await reloadOnceStored(page, "frame", { lineWidth: 0 });
  await expect(body).toHaveAttribute("stroke", "#e53935");
  await expect(frame).toHaveAttribute("stroke", "none");
  const svg = (await exported(page, "svg")).toString();
  expect(svg).toMatch(/class="shape-body"[^>]*stroke="#e53935"[^>]*stroke-width="6"/);
});

test("the outline panel fits on a small phone, also in German", async ({ browser }) => {
  const context = await browser.newContext({ ...phone(browser, 360, 667), locale: "de-DE" });
  const page = await context.newPage();
  await openBoard(page, relay);
  await page.keyboard.press("r");
  await page.mouse.click(180, 560);
  await page.keyboard.press("Escape");
  await page.locator("#bar-more").click();
  await page.locator("#outline-toggle").click();
  const box = (await page.locator(".outline-panel").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.y + box.height).toBeLessThanOrEqual(667);
  await context.close();
});

test("names the colors in words for screen readers", async ({ page }) => {
  await openBoard(page, relay);
  await page.keyboard.press("r");
  await page.mouse.click(700, 420);
  await page.keyboard.press("Escape");
  await page.getByRole("group", { name: "Fill color" }).getByRole("button", { name: "Yellow", exact: true }).click();
  await expect(page.locator(".shape-body")).toHaveAttribute("fill", "#fff176");
  await page.locator("#outline-toggle").click();
  await page.getByRole("group", { name: "Outline color" }).getByRole("button", { name: "Red", exact: true }).click();
  await expect(page.locator(".shape-body")).toHaveCSS("stroke", "rgb(229, 57, 53)");
});
