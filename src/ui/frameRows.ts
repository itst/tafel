import type { FrameEntry } from "../board/frameIndex";
import { svgElement } from "../canvas/svg";
import { t } from "../i18n";
import { frameHandle } from "./frameOrder";

const EYE = "M2.5 10S5.2 5 10 5s7.5 5 7.5 5-2.7 5-7.5 5-7.5-5-7.5-5zM12.2 10a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0z";
const CLOSED_EYE = "M3 3l14 14M8.2 5.2A7.6 7.6 0 0 1 17.5 10a11 11 0 0 1-2 2.6M5.2 7A11 11 0 0 0 2.5 10a7.8 7.8 0 0 0 10 4.3";
const ARRIVAL = "M3 10h9M9 6.5l3.5 3.5L9 13.5M16 4v12";

export type RowFacts = {
  moderating: boolean;
  /** Whether this person may put frames in order. */
  sortable: boolean;
  /** The frame people arrive at. */
  start: string | undefined;
  hidden: ReadonlySet<string>;
};

/** An icon button beside a frame, whose label says what it does. */
const iconButton = (name: "start" | "hide", entry: FrameEntry, label: string, path: string): HTMLButtonElement => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "frame-action";
  button.dataset[name] = entry.id;
  button.title = label;
  button.setAttribute("aria-label", label);
  const icon = svgElement("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" });
  icon.append(svgElement("path", { d: path }));
  button.append(icon);
  return button;
};

const hideButton = (entry: FrameEntry, facts: RowFacts): HTMLButtonElement =>
  facts.hidden.has(entry.id)
    ? iconButton("hide", entry, t("Show “{title}” to participants", entry), CLOSED_EYE)
    : iconButton("hide", entry, t("Hide what is in “{title}” from participants until you show it", entry), EYE);

const startButton = (entry: FrameEntry, facts: RowFacts): HTMLButtonElement =>
  entry.id === facts.start
    ? iconButton("start", entry, t("People who join arrive at “{title}”. Click to clear.", entry), ARRIVAL)
    : iconButton("start", entry, t("Let people who join arrive at “{title}”", entry), ARRIVAL);

const frameRow = (entry: FrameEntry, facts: RowFacts): HTMLLIElement => {
  const li = document.createElement("li");
  li.style.setProperty("--depth", String(entry.depth));
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.id = entry.id;
  button.title = entry.title;
  const swatch = document.createElement("span");
  swatch.className = "frame-swatch";
  swatch.style.background = entry.color;
  const title = document.createElement("span");
  title.className = "frame-title";
  title.textContent = entry.title;
  button.append(swatch, title);
  li.dataset.frame = entry.id;
  if (facts.sortable) li.append(frameHandle());
  li.append(button);
  if (facts.hidden.has(entry.id)) {
    li.classList.add("frame-hidden");
    if (!facts.moderating) title.textContent = t("{title} (hidden)", { title: entry.title });
  }
  if (entry.id === facts.start) li.classList.add("frame-start");
  if (facts.moderating) li.append(startButton(entry, facts), hideButton(entry, facts));
  return li;
};

/** Draws the Frames panel's `list` anew and gives the focus back to the button that had it. */
export function drawFrameRows(list: HTMLOListElement, entries: readonly FrameEntry[], facts: RowFacts): void {
  const focused = list.contains(document.activeElement) ? Object.entries((document.activeElement as HTMLElement).dataset)[0] : undefined;
  list.classList.toggle("sortable", facts.sortable);
  list.replaceChildren(...entries.map((entry) => frameRow(entry, facts)));
  if (focused) list.querySelector<HTMLButtonElement>(`button[data-${focused[0]}="${CSS.escape(focused[1]!)}"]`)?.focus();
}

/** Marks the frame this person is at, and with `follow` scrolls it into view. */
export function markCurrentRow(list: HTMLOListElement, id: string | undefined, follow: boolean): void {
  for (const button of list.querySelectorAll<HTMLButtonElement>("button[data-id]")) {
    if (button.dataset.id === id) {
      button.setAttribute("aria-current", "location");
      if (follow) button.scrollIntoView({ block: "nearest" });
    } else button.removeAttribute("aria-current");
  }
}
