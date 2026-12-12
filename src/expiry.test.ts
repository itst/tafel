import { expect, it } from "vitest";
import { expiryWarning } from "./expiry";

const DAY = 86_400_000;

it("warns in the last two days of a week", () => {
  expect(expiryWarning(0, 7, 4 * DAY)).toBeUndefined();
  expect(expiryWarning(0, 7, 5 * DAY + 1)).toBe(7 * DAY);
});

it("warns in the second half of a one-day retention", () => {
  expect(expiryWarning(0, 1, DAY / 2 - 1)).toBeUndefined();
  expect(expiryWarning(0, 1, DAY / 2 + 1)).toBe(DAY);
});

it("stays silent when the relay sent no time or no retention", () => {
  expect(expiryWarning(undefined, 7, 6 * DAY)).toBeUndefined();
  expect(expiryWarning(0, undefined, 6 * DAY)).toBeUndefined();
});

it("keeps warning once the time has passed, until the relay removes the board", () => {
  expect(expiryWarning(0, 7, 8 * DAY)).toBe(7 * DAY);
});

it("stays silent for a last change that is not a time", () => {
  expect(expiryWarning(Number.NaN, 7, 6 * DAY)).toBeUndefined();
});
