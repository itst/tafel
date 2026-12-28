/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from "vitest";
import html from "../../index.html?raw";
import { ask, tell } from "./ask";

const dialog = (): HTMLDialogElement => document.querySelector<HTMLDialogElement>("#question-dialog")!;
const heading = (): string => dialog().querySelector("h2")!.textContent;
const press = (value: string): void => dialog().querySelector<HTMLButtonElement>(`button[value="${value}"]`)!.click();
const question = { title: "Delete it?", text: "For good.", action: "Delete" };

beforeEach(() => {
  document.body.innerHTML = html.match(/<dialog id="question-dialog"[^]*?<\/dialog>/)![0];
});

describe("ask", () => {
  it("answers yes only for the button that does it", async () => {
    const answer = ask(question);
    expect(dialog().open).toBe(true);
    expect(heading()).toBe("Delete it?");
    press("yes");
    expect(await answer).toBe(true);
    const second = ask(question);
    press("cancel");
    expect(await second).toBe(false);
  });

  it("takes closing in any other way, as with Escape, for a no, also after a yes", async () => {
    const first = ask(question);
    press("yes");
    await first;
    const second = ask(question);
    dialog().close();
    expect(await second).toBe(false);
  });

  it("asks one question after the other", async () => {
    const first = ask(question);
    const second = ask({ ...question, title: "Leave?" });
    expect(heading()).toBe("Delete it?");
    press("yes");
    expect(await first).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(heading()).toBe("Leave?");
    press("cancel");
    expect(await second).toBe(false);
  });

  it("tells something without a choice", async () => {
    const told = tell("Not imported", "It is no board.");
    expect(dialog().querySelector<HTMLElement>('button[value="cancel"]')!.hidden).toBe(true);
    press("yes");
    await told;
    void ask(question);
    expect(dialog().querySelector<HTMLElement>('button[value="cancel"]')!.hidden).toBe(false);
  });
});
