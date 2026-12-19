/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it } from "vitest";
import { setupBoardsMenu, type BoardsSource } from "./boardsMenu";

type Board = { id: string; name: string; shared: boolean };

function fakeSource(boards: Board[], currentId: string) {
  const listeners: (() => void)[] = [];
  const state = { list: boards, currentId, opened: [] as string[], renamed: [] as string[] };
  const source: BoardsSource = {
    get list() {
      return state.list;
    },
    get currentId() {
      return state.currentId;
    },
    get name() {
      return state.list.find((board) => board.id === state.currentId)?.name ?? "";
    },
    open: (id) => state.opened.push(id),
    rename: (name) => state.renamed.push(name),
    onChange: (listener) => listeners.push(listener),
  };
  return { state, source, change: () => listeners.forEach((listener) => listener()) };
}

const TWO: Board[] = [
  { id: "a", name: "Welcome to Tafel", shared: false },
  { id: "b", name: "Sprint retrospective", shared: false },
];

const list = (): HTMLElement => document.querySelector<HTMLElement>("#board-list")!;
const title = (): HTMLElement => document.querySelector<HTMLElement>("#board-title")!;
const entries = (): HTMLElement[] => [...list().querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
const field = (): HTMLInputElement | null => title().querySelector("input");

function type(text: string): HTMLInputElement {
  const input = field()!;
  input.value = text;
  return input;
}

const press = (input: HTMLInputElement, key: string): boolean => input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));

beforeEach(() => {
  const boardList = document.createElement("div");
  boardList.id = "board-list";
  const boardTitle = document.createElement("div");
  boardTitle.id = "board-title";
  document.body.replaceChildren(boardList, boardTitle);
});

describe("setupBoardsMenu", () => {
  it("lists every board with the open one checked", () => {
    setupBoardsMenu(fakeSource(TWO, "b").source);
    expect(entries().map((entry) => entry.textContent)).toEqual(["Welcome to Tafel", "Sprint retrospective"]);
    expect(entries().map((entry) => entry.getAttribute("aria-checked"))).toEqual(["false", "true"]);
  });

  it("marks shared boards with an icon that says so, and keeps its place free on local ones", () => {
    const { state, source, change } = fakeSource([TWO[0], { ...TWO[1], shared: true }], "a");
    setupBoardsMenu(source);
    const marks = (): (string | null)[] => entries().map((entry) => entry.querySelector(".shared-mark")!.getAttribute("aria-label"));
    expect(marks()).toEqual([null, "Shared"]);
    expect(entries()[1].querySelector<HTMLElement>(".shared-mark")!.title).toBe("Shared");
    expect(entries().map((entry) => entry.querySelector("svg") !== null)).toEqual([false, true]);
    state.list = TWO.map((board) => ({ ...board, shared: true }));
    change();
    expect(marks()).toEqual(["Shared", "Shared"]);
  });

  it("opens the board that was clicked", () => {
    const { state, source } = fakeSource(TWO, "a");
    setupBoardsMenu(source);
    entries()[1].click();
    expect(state.opened).toEqual(["b"]);
  });

  it("shows the name in the bar, also as its tooltip", () => {
    setupBoardsMenu(fakeSource(TWO, "b").source);
    expect(title().textContent).toBe("Sprint retrospective");
    expect(title().title).toBe("Sprint retrospective");
  });

  it("names the browser tab after the open board, also while its name is being edited", () => {
    const { state, source, change } = fakeSource(TWO, "a");
    const menu = setupBoardsMenu(source);
    expect(document.title).toBe("Welcome to Tafel – Tafel");
    state.currentId = "b";
    change();
    expect(document.title).toBe("Sprint retrospective – Tafel");
    menu.startRename();
    state.list = [{ id: "b", name: "Renamed by someone else", shared: false }];
    change();
    expect(document.title).toBe("Renamed by someone else – Tafel");
  });

  it("shows a name that looks like markup as text", () => {
    const name = "<img src=x onerror=alert(1)>";
    setupBoardsMenu(fakeSource([{ id: "a", name, shared: false }], "a").source);
    expect(title().textContent).toBe(name);
    expect(entries()[0].textContent).toBe(name);
    expect(document.querySelector("img")).toBeNull();
  });

  it("follows changes", () => {
    const { state, source, change } = fakeSource(TWO, "a");
    setupBoardsMenu(source);
    state.list = [...TWO, { id: "c", name: "Lean Coffee", shared: false }];
    state.currentId = "c";
    change();
    expect(entries().map((entry) => entry.textContent)).toEqual(["Welcome to Tafel", "Sprint retrospective", "Lean Coffee"]);
    expect(entries()[2].getAttribute("aria-checked")).toBe("true");
    expect(title().textContent).toBe("Lean Coffee");
  });

  it("rename shows the name selected in a field", () => {
    setupBoardsMenu(fakeSource(TWO, "a").source).startRename();
    const input = field()!;
    expect(input.value).toBe("Welcome to Tafel");
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
  });

  it("Enter keeps the change, once", () => {
    const { state, source } = fakeSource(TWO, "a");
    setupBoardsMenu(source).startRename();
    const input = type("Retro");
    press(input, "Enter");
    input.dispatchEvent(new FocusEvent("blur"));
    expect(state.renamed).toEqual(["Retro"]);
    expect(field()).toBeNull();
  });

  it("leaving the field keeps the change", () => {
    const { state, source } = fakeSource(TWO, "a");
    setupBoardsMenu(source).startRename();
    type("Retro").dispatchEvent(new FocusEvent("blur"));
    expect(state.renamed).toEqual(["Retro"]);
    expect(field()).toBeNull();
  });

  it("leaving the field without an edit changes nothing", () => {
    const { state, source } = fakeSource(TWO, "a");
    setupBoardsMenu(source).startRename();
    field()!.dispatchEvent(new FocusEvent("blur"));
    expect(state.renamed).toEqual([]);
    expect(title().textContent).toBe("Welcome to Tafel");
  });

  it("Escape drops it", () => {
    const { state, source } = fakeSource(TWO, "a");
    setupBoardsMenu(source).startRename();
    press(type("Retro"), "Escape");
    expect(state.renamed).toEqual([]);
    expect(field()).toBeNull();
    expect(title().textContent).toBe("Welcome to Tafel");
  });

  it('an empty name becomes "Untitled board"', () => {
    const { state, source } = fakeSource(TWO, "a");
    setupBoardsMenu(source).startRename();
    press(type("   "), "Enter");
    expect(state.renamed).toEqual(["Untitled board"]);
  });

  it("a change elsewhere does not end a rename", () => {
    const { state, source, change } = fakeSource(TWO, "a");
    setupBoardsMenu(source).startRename();
    const input = type("Ret");
    state.list = [...TWO, { id: "c", name: "Lean Coffee", shared: false }];
    change();
    expect(field()).toBe(input);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("Ret");
    expect(entries()).toHaveLength(3);
  });
});
