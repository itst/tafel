/** @vitest-environment happy-dom */
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import html from "../index.html?raw";
import { setupDialogs } from "./dialogs";

const dialogs = html.match(/<dialog[^]*?<\/dialog>/g)!.join("");

/** Presses Enter in a field and returns the value of the button that submitted the form, if any. */
function enter(field: HTMLElement, init: KeyboardEventInit = {}): string | undefined {
  let pressed: string | undefined;
  field.closest("form")!.addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      pressed = (e.submitter as HTMLButtonElement).value;
    },
    { once: true },
  );
  field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init }));
  return pressed;
}

const fieldOf = (dialog: string, name: string): HTMLInputElement => document.querySelector<HTMLInputElement>(`#${dialog} [name="${name}"]`)!;

describe("Enter in a dialog", () => {
  beforeAll(() => setupDialogs());
  beforeEach(() => {
    document.body.innerHTML = dialogs;
    for (const input of document.querySelectorAll<HTMLInputElement>("dialog input[required]")) {
      if (input.type !== "number") input.value = "long enough to be valid";
    }
  });

  it.each([
    ["share-dialog", "password", "share"],
    ["join-dialog", "password", "join"],
    ["timer-dialog", "minutes", "start"],
    ["vote-dialog", "votes", "start"],
  ])("confirms %s", (dialog, name, action) => {
    expect(enter(fieldOf(dialog, name))).toBe(action);
  });

  it("starts the timer with the minutes typed, not with the first preset", () => {
    const preset = document.createElement("button");
    preset.value = "pick:1";
    document.querySelector("#timer-picks")!.append(preset);
    expect(enter(fieldOf("timer-dialog", "minutes"))).toBe("start");
  });

  it("does nothing while the button is disabled", () => {
    document.querySelector<HTMLButtonElement>("#join-dialog .primary")!.disabled = true;
    expect(enter(fieldOf("join-dialog", "password"))).toBeUndefined();
  });

  it("leaves Enter to an input method that is still composing text", () => {
    expect(enter(fieldOf("join-dialog", "name"), { isComposing: true })).toBeUndefined();
  });

  it("leaves Enter on a button to that button", () => {
    const cancel = document.querySelector<HTMLElement>('#join-dialog [value="cancel"]')!;
    expect(enter(cancel)).toBeUndefined();
  });
});
