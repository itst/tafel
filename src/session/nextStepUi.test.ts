/** @vitest-environment happy-dom */
import { Awareness } from "y-protocols/awareness";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import html from "../../index.html?raw";
import { BoardDoc } from "../board/boardDoc";
import { Controller } from "../canvas/controller";
import { Facilitation } from "./facilitation";
import { createBoxItem, textOf, type BoxItem, type Item } from "../board/model";
import { setupNextStep } from "./nextStepUi";
import { removeItems } from "../board/ops";
import { Renderer } from "../canvas/render";
import { Store } from "../board/store";

const markup = html.match(/<button id="next-step-item"[^]*?<\/button>/)![0] + html.match(/<dialog id="next-step-dialog"[^]*?<\/dialog>/)![0];
const frame = (title: string, x: number): BoxItem => createBoxItem("frame", { x, y: 100, w: 600, h: 400 }, title);
const sticky = (text: string, x: number): BoxItem => createBoxItem("sticky", { x, y: 120, w: 160, h: 160 }, text);

const [one, two, three] = [frame("Step 1", 0), frame("Step 2", 1000), frame("Step 3", 2000)];
const [first, second] = [sticky("first", 20), sticky("second", 220)];

/** A shared board of three steps that this person moderates, looking at the first. */
function setup(items: Item[] = [one, two, three, first, second]) {
  const board = BoardDoc.fromItems("Board", items);
  const store = new Store("id", board, { x: 0, y: 0, zoom: 1 });
  const renderer = new Renderer(document.body);
  Object.defineProperty(renderer.svg, "clientWidth", { value: 1000 });
  Object.defineProperty(renderer.svg, "clientHeight", { value: 700 });
  const controller = new Controller(store, renderer);
  const quiet = (): void => {};
  const facilitation = new Facilitation("id", board, new Awareness(board.doc), {
    shared: () => true,
    holdChanged: quiet,
    moderationChanged: quiet,
    writingLapsed: quiet,
  });
  facilitation.setModerating(true);
  const session = { shared: true };
  const update = setupNextStep({ store, facilitation }, controller, renderer, () => session.shared && facilitation.moderation.moderating);
  store.subscribe(update);
  facilitation.voting.onChange(update);
  facilitation.settings.onChange(update);
  const said: string[] = [];
  controller.onNotice((message) => said.push(message));
  const look = (id: string): void => controller.viewport.goToFrame(store.find(id) as Extract<Item, { kind: "frame" }>);
  look(one.id);
  const vote = (): unknown => facilitation.voting.start({ votesPerPerson: 3, allowStacking: true }, Date.now());
  const named = (text: string): Item[] => store.items.filter((item) => textOf(item) === text);
  return { store, renderer, controller, facilitation, session, update, said, look, vote, named };
}

const item = (): HTMLButtonElement => document.querySelector("#next-step-item")!;
const dialog = (): HTMLDialogElement => document.querySelector("#next-step-dialog")!;
const picker = (name: "from" | "to"): HTMLSelectElement => dialog().querySelector(`select[name="${name}"]`)!;
const titles = (name: "from" | "to"): string[] => [...picker(name).options].map((option) => option.textContent!);
const chosen = (name: "from" | "to"): string => picker(name).selectedOptions[0].textContent!;
const hint = (): string => dialog().querySelector(".hint")!.textContent!;
const copyButton = (): HTMLButtonElement => dialog().querySelector('button[value="copy"]')!;
const choose = (name: "from" | "to", id: string): void => {
  picker(name).value = id;
  picker(name).dispatchEvent(new Event("change", { bubbles: true }));
};
const copy = async (): Promise<void> => {
  dialog().close("copy");
  await vi.advanceTimersByTimeAsync(20);
};

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers();
  document.body.innerHTML = markup;
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("Copy stickies to next step…", () => {
  it("starts with the frame in view and the one after it", () => {
    setup();
    item().click();
    expect(dialog().open).toBe(true);
    expect(titles("from")).toEqual(["Step 1", "Step 2", "Step 3"]);
    expect(chosen("from")).toBe("Step 1");
    expect(titles("to")).toEqual(["Choose a frame", "Step 2", "Step 3"]);
    expect(chosen("to")).toBe("Step 2");
    expect(hint()).toBe("2 stickies. The originals stay here, locked.");
    expect(copyButton().disabled).toBe(false);
  });

  it("starts with selected stickies, and lets people take the frame instead", () => {
    const { store } = setup([one, two, three, first, second, sticky("elsewhere", 2020)]);
    store.select([store.items.at(-1)!.id]);
    item().click();
    expect(titles("from")).toEqual(["Selected stickies", "Step 1", "Step 2", "Step 3"]);
    expect(chosen("from")).toBe("Selected stickies");
    expect(titles("to")).toEqual(["Choose a frame", "Step 1", "Step 2", "Step 3"]);
    expect(chosen("to")).toBe("Step 2");
    expect(hint()).toBe("1 sticky. The original stays here, locked.");
    choose("from", two.id);
    expect(chosen("to")).toBe("Step 3");
    expect(hint()).toBe("There are no stickies to copy here");
    choose("from", one.id);
    expect(chosen("to")).toBe("Step 2");
    expect(hint()).toContain("2 stickies");
  });

  it("does not offer a selection without stickies", () => {
    const { store } = setup();
    store.select([one.id]);
    item().click();
    expect(chosen("from")).toBe("Step 1");
    expect(titles("from")).not.toContain("Selected stickies");
  });

  it("asks for a target after the last frame and does not copy without one", async () => {
    const { store, look } = setup([one, two, three, first, sticky("last", 2020)]);
    look(three.id);
    const before = store.items;
    item().click();
    expect(chosen("to")).toBe("Choose a frame");
    expect(picker("to").required).toBe(true);
    expect(picker("to").checkValidity()).toBe(false);
    copyButton().click();
    expect(dialog().open).toBe(true);
    await copy();
    expect(store.items).toBe(before);
  });

  it("says when there is nothing to copy", () => {
    const { look } = setup();
    look(two.id);
    item().click();
    expect(hint()).toBe("There are no stickies to copy here");
    expect(copyButton().disabled).toBe(true);
  });

  it("gives the reason instead of opening during private writing, during a vote and without a second frame", () => {
    const { facilitation, vote, said } = setup();
    expect(item().getAttribute("aria-disabled")).toBe("false");
    facilitation.startWriting(undefined);
    expect(item().getAttribute("aria-disabled")).toBe("true");
    item().click();
    facilitation.endWriting();
    vote();
    expect(item().getAttribute("aria-disabled")).toBe("true");
    item().click();
    expect(dialog().open).toBe(false);
    expect(said).toEqual(["End private writing first: not everyone's notes have arrived yet", "End the vote first: locked stickies cannot be voted on"]);
    facilitation.voting.end(Date.now());
    expect(item().getAttribute("aria-disabled")).toBe("false");
  });

  it("asks for a second frame", () => {
    const { said } = setup([one, first]);
    item().click();
    expect(dialog().open).toBe(false);
    expect(said).toEqual(["Add a frame for the next step first"]);
  });

  it("copies, goes there and says so", async () => {
    const { store, controller, said, named } = setup();
    item().click();
    await copy();
    expect(named("first").map((note) => note.locked ?? false)).toEqual([true, false]);
    expect(store.selection.size).toBe(2);
    expect(controller.viewport.frameInView()).toBe(two.id);
    expect(said).toEqual(["2 stickies copied to Step 2"]);
  });

  it("does nothing when canceled", async () => {
    const { store } = setup();
    const before = store.items;
    item().click();
    dialog().close("cancel");
    await vi.advanceTimersByTimeAsync(20);
    expect(store.items).toBe(before);
  });

  it("says how many did not fit", async () => {
    const small = createBoxItem("frame", { x: 1000, y: 100, w: 200, h: 200 }, "Small");
    const { said } = setup([one, small, first, second]);
    item().click();
    await copy();
    expect(said).toEqual(["2 stickies copied to Small", "1 did not fit and lies below the frame"]);
  });

  it("copies nothing when a vote started while the dialog was open", async () => {
    const { store, vote, said } = setup();
    item().click();
    vote();
    const before = store.items;
    await copy();
    expect(store.items).toBe(before);
    expect(said).toEqual(["End the vote first: locked stickies cannot be voted on"]);
  });

  it.each([
    ["target", two],
    ["source", one],
  ])("copies nothing when the %s is gone", async (_, gone) => {
    const { store, said } = setup();
    item().click();
    store.commit(removeItems(store.items, new Set([gone.id])));
    const before = store.items;
    await copy();
    expect(store.items).toBe(before);
    expect(said).toEqual(["That frame is no longer on the board"]);
  });

  it("copies what is there when Copy is pressed", async () => {
    const { store, said, named } = setup();
    item().click();
    store.commit([...store.items, sticky("late", 420)]);
    expect(hint()).toContain("3 stickies");
    await copy();
    expect(named("late")).toHaveLength(2);
    expect(said).toEqual(["3 stickies copied to Step 2"]);
  });

  it("closes when moderation ends", async () => {
    const { store, facilitation, update } = setup();
    const before = store.items;
    item().click();
    facilitation.setModerating(false);
    update();
    expect(dialog().open).toBe(false);
    await vi.advanceTimersByTimeAsync(20);
    expect(store.items).toBe(before);
  });
});

describe("the button on the frame", () => {
  const shown = (renderer: Renderer): string | undefined => renderer.stepButtonLayer.querySelector("[data-step-button]")?.getAttribute("data-step-button") ?? undefined;
  const label = (renderer: Renderer): string => renderer.stepButtonLayer.querySelector("[data-step-button] text")!.textContent!;
  const press = (renderer: Renderer, type: string): boolean =>
    renderer.stepButtonLayer.querySelector("[data-step-button] rect")!.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }));

  it("is on the frame in view, for a moderator of a shared board", () => {
    const { renderer, look, session, facilitation, update } = setup([one, two, three, first, second, sticky("next", 1020)]);
    expect(shown(renderer)).toBe(one.id);
    expect(label(renderer)).toBe("Copy 2 stickies →");
    look(two.id);
    expect(shown(renderer)).toBe(two.id);
    expect(label(renderer)).toBe("Copy 1 sticky →");
    look(three.id);
    expect(shown(renderer)).toBeUndefined();
    look(one.id);
    session.shared = false;
    update();
    expect(shown(renderer)).toBeUndefined();
    session.shared = true;
    facilitation.setModerating(false);
    update();
    expect(shown(renderer)).toBeUndefined();
  });

  it("goes during private writing and a vote, and comes back", () => {
    const { renderer, facilitation, vote } = setup();
    facilitation.startWriting(undefined);
    expect(shown(renderer)).toBeUndefined();
    facilitation.endWriting();
    expect(shown(renderer)).toBe(one.id);
    vote();
    expect(shown(renderer)).toBeUndefined();
    facilitation.voting.end(Date.now());
    expect(shown(renderer)).toBe(one.id);
  });

  it("goes while a label is edited or something is dragged", () => {
    const { store, renderer, controller } = setup();
    store.select([first.id]);
    controller.editSelection();
    expect(shown(renderer)).toBeUndefined();
    controller.finishEditing();
    expect(shown(renderer)).toBe(one.id);
    store.dragTo(new Map([[first.id, { x: 30, y: 130, w: 160, h: 160 }]]));
    expect(shown(renderer)).toBeUndefined();
    store.endDrag();
    expect(shown(renderer)).toBe(one.id);
  });

  it("opens the dialog for its frame, whatever is selected", () => {
    const { store, renderer } = setup([one, two, three, first, second, sticky("elsewhere", 2020)]);
    store.select([store.items.at(-1)!.id]);
    press(renderer, "click");
    expect(dialog().open).toBe(true);
    expect(chosen("from")).toBe("Step 1");
    expect(chosen("to")).toBe("Step 2");
    expect(hint()).toContain("2 stickies");
  });

  it("keeps a press from the canvas", () => {
    const { store, renderer } = setup();
    const reached = vi.fn();
    for (const type of ["pointerdown", "click", "dblclick", "contextmenu"]) renderer.svg.addEventListener(type, reached);
    const { items, selection } = store;
    expect(press(renderer, "pointerdown")).toBe(false);
    for (const type of ["click", "dblclick", "contextmenu"]) press(renderer, type);
    expect(reached).not.toHaveBeenCalled();
    expect(store.items).toBe(items);
    expect(store.selection).toBe(selection);
  });

  it("is gone from a frame whose stickies were copied", async () => {
    const { renderer, look } = setup();
    press(renderer, "click");
    await copy();
    expect(shown(renderer)).toBe(two.id);
    look(one.id);
    expect(shown(renderer)).toBeUndefined();
  });
});
