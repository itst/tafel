import { $, setText } from "../dom";
import { t } from "../i18n";

/** What the Boards menu needs of the boards in this browser. */
export interface BoardsSource {
  readonly list: { id: string; name: string; shared: boolean }[];
  readonly currentId: string;
  readonly name: string;
  open(id: string): void;
  rename(name: string): void;
  onChange(listener: () => void): void;
}

export interface BoardsMenu {
  startRename(): void;
}

/** Below this width the name's place in the bar is too narrow to type in, so the rename field lies over the bar instead. */
const MIN_FIELD_WIDTH = 160;

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const PEOPLE = "M10 16v-1.5a3.5 3.5 0 0 0-3.5-3.5h-1A3.5 3.5 0 0 0 2 14.5V16M6 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5M18 16v-1.5a3.5 3.5 0 0 0-3.5-3.5H13M13 3.6a2.5 2.5 0 0 1 0 4.8";

/** The place before a board's name: an icon for a shared board, empty for a local one, so all names start in line. */
function sharedMark(shared: boolean): HTMLElement {
  const mark = document.createElement("span");
  mark.className = "shared-mark";
  if (!shared) return mark;
  mark.setAttribute("role", "img");
  mark.setAttribute("aria-label", t("Shared"));
  mark.title = t("Shared");
  const icon = document.createElementNS(SVG_NAMESPACE, "svg");
  icon.setAttribute("class", "icon");
  icon.setAttribute("viewBox", "0 0 20 20");
  icon.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NAMESPACE, "path");
  path.setAttribute("d", PEOPLE);
  icon.append(path);
  mark.append(icon);
  return mark;
}

/**
 * The board list in the Boards menu and the board's name in the middle of the bar, which "Rename board…" turns into
 * a field. Leaving the field without an edit writes nothing, so it never undoes a rename someone else made meanwhile.
 * The browser tab is named after the board too, its name first, so narrow tabs can be told apart.
 */
export function setupBoardsMenu(source: BoardsSource): BoardsMenu {
  const list = $<HTMLElement>("#board-list");
  const title = $<HTMLElement>("#board-title");
  let field: HTMLInputElement | undefined;
  let nameBefore = "";

  const renderList = (): void => {
    list.replaceChildren(
      ...source.list.map((board) => {
        const entry = document.createElement("button");
        entry.setAttribute("role", "menuitemradio");
        entry.setAttribute("aria-checked", String(board.id === source.currentId));
        entry.dataset.board = board.id;
        entry.append(sharedMark(board.shared), board.name);
        entry.title = board.name;
        return entry;
      }),
    );
  };

  const renderTitle = (): void => {
    const tabTitle = `${source.name} – Tafel`;
    if (document.title !== tabTitle) document.title = tabTitle;
    if (field) return;
    setText(title, source.name);
    if (title.title !== source.name) title.title = source.name;
  };

  const render = (): void => {
    renderList();
    renderTitle();
  };

  const endRename = (keep: boolean): void => {
    const input = field;
    if (!input) return;
    field = undefined;
    input.remove();
    title.classList.remove("cramped");
    const name = input.value.trim() || t("Untitled board");
    if (keep && name !== nameBefore) source.rename(name);
    renderTitle();
  };

  const startRename = (): void => {
    if (field) return;
    const input = document.createElement("input");
    nameBefore = source.name;
    input.value = nameBefore;
    input.spellcheck = false;
    input.setAttribute("aria-label", t("Board name"));
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") endRename(true);
      else if (e.key === "Escape") endRename(false);
      else return;
      e.preventDefault();
      e.stopPropagation();
    });
    input.addEventListener("blur", () => endRename(true));
    field = input;
    title.classList.toggle("cramped", title.clientWidth < MIN_FIELD_WIDTH);
    title.title = "";
    title.replaceChildren(input);
    input.focus();
    input.select();
  };

  list.addEventListener("click", (e) => {
    const id = (e.target as Element).closest<HTMLElement>("[data-board]")?.dataset.board;
    if (id !== undefined && id !== source.currentId) source.open(id);
  });
  source.onChange(render);
  render();
  return { startRename };
}
