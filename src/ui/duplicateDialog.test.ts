/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from "vitest";
import html from "../../index.html?raw";
import type { KeptStickies } from "../board/duplicate";
import { setupDuplicateDialog } from "./duplicateDialog";
import { createBoxItem, type Item } from "../board/model";

const markup = html.match(/<dialog id="duplicate-dialog"[^]*?<\/dialog>/)![0];
const box = { x: 0, y: 0, w: 100, h: 100 };
const sticky = (locked = false): Item => ({ ...createBoxItem("sticky", box), ...(locked ? { locked: true as const } : {}) });

function setup(items: Item[], concealed: ReadonlySet<string> = new Set()) {
  const state = { kept: [] as KeptStickies[], done: 0 };
  const open = setupDuplicateDialog({ items, concealed, duplicate: async (kept) => void state.kept.push(kept) }, () => (state.done += 1));
  return { state, open };
}

const dialog = (): HTMLDialogElement => document.querySelector<HTMLDialogElement>("#duplicate-dialog")!;
const input = (selector: string): HTMLInputElement => dialog().querySelector<HTMLInputElement>(selector)!;
const lockedLine = (): HTMLElement => dialog().querySelector<HTMLElement>(".duplicate-locked")!;
const choose = (value: string): void => {
  input(`input[name="stickies"][value="${value}"]`).checked = true;
  dialog().querySelector("form")!.dispatchEvent(new Event("change"));
};
const close = async (value: string): Promise<void> => {
  dialog().close(value);
  await new Promise((resolve) => setTimeout(resolve));
};

describe("Duplicate board…", () => {
  beforeEach(() => {
    document.body.innerHTML = markup;
  });

  it("duplicates a board without sticky notes at once", async () => {
    const { state, open } = setup([createBoxItem("rect", box)]);
    await open();
    expect(dialog().open).toBe(false);
    expect(state).toEqual({ kept: ["all"], done: 1 });
  });

  it("asks first, with everything chosen and the number of sticky notes, leaving out concealed ones", async () => {
    const hidden = sticky();
    const { state, open } = setup([sticky(), sticky(true), hidden], new Set([hidden.id]));
    await open();
    expect(dialog().open).toBe(true);
    expect(input('input[value="all"]').checked).toBe(true);
    expect(dialog().textContent).toContain("Without sticky notes (2)");
    expect(lockedLine().hidden).toBe(true);
    await close("duplicate");
    expect(state).toEqual({ kept: ["all"], done: 1 });
  });

  it("offers to keep the locked sticky notes only without sticky notes, and only if there are any", async () => {
    const { state, open } = setup([sticky(), sticky(true)]);
    await open();
    choose("none");
    expect(lockedLine().hidden).toBe(false);
    expect(lockedLine().textContent).toContain("Keep locked sticky notes (1)");
    expect(input('input[name="locked"]').checked).toBe(true);
    await close("duplicate");
    expect(state.kept).toEqual(["locked"]);

    await open();
    choose("none");
    input('input[name="locked"]').checked = false;
    await close("duplicate");
    expect(state.kept).toEqual(["locked", "none"]);

    const unlocked = setup([sticky()]);
    await unlocked.open();
    choose("none");
    expect(lockedLine().hidden).toBe(true);
  });

  it("does nothing when canceled", async () => {
    const { state, open } = setup([sticky()]);
    await open();
    await close("cancel");
    expect(state).toEqual({ kept: [], done: 0 });
  });
});
