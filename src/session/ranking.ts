import { ask } from "../ui/ask";
import { $ } from "../dom";
import { closesOnEscape } from "../ui/escape";
import { frameTitle } from "../board/frameIndex";
import { locale, t, tn } from "../i18n";
import { hasText, type Item } from "../board/model";
import { ranked, type VoteResult } from "./voting";

const LABEL_CHARS = 60;
const EDGE = 8;

/** How an item is named in a ranked list: its text (first 60 characters, whitespace collapsed), or what it is. */
export function itemLabel(item: Item): string {
  if (item.kind === "image") return t("Image");
  if (item.kind === "icon") return t("Icon");
  const text = hasText(item) ? item.text.replace(/\s+/g, " ").trim().slice(0, LABEL_CHARS) : "";
  return text || (item.kind === "sticky" ? t("Sticky note") : item.kind === "shape" ? t("Shape") : t("Element"));
}

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = ""): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
};

/** What the ranking shows and what its buttons do. `results` runs from the oldest to the newest. */
export type RankingSource = {
  results(): VoteResult[];
  items(): Item[];
  moderating(): boolean;
  isHidden(round: string): boolean;
  toggleHidden(round: string): void;
  remove(round: string): void;
};

export type Ranking = {
  /** Opens below `from`, or closes when `from` opened it. */
  toggle(from: Element): void;
  close(): void;
  /** Shows what changed, while it is open. */
  update(): void;
};

/**
 * The ranked results, newest first, in a box that a person opens and that takes the focus. It closes on Escape, on
 * its close button and on a press anywhere else.
 */
export function setupRanking(source: RankingSource): Ranking {
  const box = $<HTMLElement>("#ranking");
  const content = $<HTMLElement>("#ranking-content");
  let opener: Element | undefined;
  let below = { left: 0, bottom: 0 };
  let shownKey = "";

  const place = (): void => {
    const top = Math.min(below.bottom + EDGE, innerHeight - box.offsetHeight - EDGE);
    box.style.left = `${Math.max(EDGE, Math.min(below.left, innerWidth - box.offsetWidth - EDGE))}px`;
    box.style.top = `${Math.max(EDGE, top)}px`;
  };

  const close = (): void => {
    layer.set(false);
    box.hidden = true;
    opener = undefined;
  };
  /** Closes and gives the focus back to the button that opened it. */
  const leave = (): void => {
    const from = opener;
    close();
    if (from instanceof HTMLElement && from.isConnected) from.focus();
  };
  const layer = closesOnEscape(leave, box);

  const details = (result: VoteResult, byId: Map<string, Item>): { time: string; meta: string } => {
    const scopeItem = result.scope === undefined ? undefined : byId.get(result.scope);
    const scope = result.scope === undefined ? t("Whole board") : scopeItem?.kind === "frame" ? frameTitle(scopeItem) : t("Deleted frame");
    const total = Object.values(result.totals).reduce((sum, n) => sum + n, 0);
    return {
      time: new Date(result.endedAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }),
      meta: `${scope} · ${tn(total, "1 vote", "{count} votes")}`,
    };
  };

  const rankedList = (result: VoteResult, items: Item[], byId: Map<string, Item>): HTMLElement => {
    const rows = ranked(result, items);
    if (rows.length === 0) return element("p", t("No votes on existing elements."), "hint");
    const list = element("ol", "", "ranked");
    list.append(
      ...rows.map((row) => {
        const entry = element("li");
        entry.append(element("span", itemLabel(byId.get(row.id)!), "ranked-label"), element("span", String(row.votes), "ranked-votes"));
        return entry;
      }),
    );
    return list;
  };

  const actionButton = (action: "toggle" | "delete", round: string, text: string): HTMLButtonElement => {
    const button = element("button", text, action === "delete" ? "danger-text" : "");
    button.type = "button";
    button.dataset.action = action;
    button.dataset.round = round;
    button.dataset.focus = `${action} ${round}`;
    return button;
  };

  const actions = (round: string, newest: boolean): HTMLElement => {
    const row = element("div", "", "result-actions");
    if (newest) row.append(actionButton("toggle", round, source.isHidden(round) ? t("Show on board") : t("Hide on board")));
    if (source.moderating()) row.append(actionButton("delete", round, t("Delete result")));
    return row;
  };

  /** A part that opens by its summary, and stays open when the list is drawn again. */
  const folded = (name: string, summary: HTMLElement, opened: ReadonlySet<string>, ...parts: HTMLElement[]): HTMLDetailsElement => {
    const el = element("details");
    el.dataset.name = name;
    el.open = opened.has(name);
    summary.dataset.focus = name;
    el.append(summary, ...parts);
    return el;
  };

  const draw = (results: VoteResult[], items: Item[], byId: Map<string, Item>): void => {
    const [newest, ...earlier] = [...results].reverse();
    const focused = content.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.focus : undefined;
    const opened = new Set([...content.querySelectorAll<HTMLDetailsElement>("details[open]")].map((el) => el.dataset.name!));
    const { time, meta } = details(newest, byId);
    const parts = [element("p", `${time} · ${meta}`, "result-meta"), rankedList(newest, items, byId), actions(newest.round, true)];
    if (earlier.length > 0) {
      const list = element("ol");
      list.id = "earlier-results";
      list.append(
        ...earlier.map((result) => {
          const about = details(result, byId);
          const summary = element("summary");
          summary.append(element("span", about.time, "result-time"), " ", element("span", about.meta, "result-meta"));
          const entry = element("li");
          entry.append(folded(result.round, summary, opened, rankedList(result, items, byId), actions(result.round, false)));
          return entry;
        }),
      );
      parts.push(folded("earlier", element("summary", t("Earlier votes ({count})", { count: earlier.length })), opened, list));
    }
    content.replaceChildren(...parts);
    if (focused === undefined) return;
    const same = [...content.querySelectorAll<HTMLElement>("[data-focus]")].find((el) => el.dataset.focus === focused);
    (same ?? box).focus({ preventScroll: true });
  };

  const update = (): void => {
    if (box.hidden) return;
    const results = source.results();
    if (results.length === 0) return leave();
    const items = source.items();
    const byId = new Map(items.map((item) => [item.id, item]));
    const key = JSON.stringify([
      source.moderating(),
      results.map((result) => [result.round, source.isHidden(result.round), details(result, byId), ranked(result, items).map((row) => [row.votes, itemLabel(byId.get(row.id)!)])]),
    ]);
    if (key === shownKey) return;
    shownKey = key;
    draw(results, items, byId);
    place();
  };

  const askToRemove = async (round: string): Promise<void> => {
    const sure = await ask({ title: t("Delete this result for everyone?"), text: t("This can't be undone."), action: t("Delete result") });
    if (sure && source.moderating()) source.remove(round);
  };

  content.addEventListener("click", (e) => {
    const { action, round } = (e.target as Element).closest<HTMLButtonElement>("button[data-round]")?.dataset ?? {};
    if (!round) return;
    if (action === "toggle") source.toggleHidden(round);
    else if (source.moderating()) void askToRemove(round);
  });
  content.addEventListener("toggle", place, true);
  $<HTMLButtonElement>("#ranking-close").addEventListener("click", leave);
  window.addEventListener("resize", () => {
    if (!box.hidden) place();
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      const target = e.target as Element;
      if (!box.hidden && !box.contains(target) && !opener?.contains(target) && !target.closest("dialog")) close();
    },
    true,
  );

  return {
    toggle(from) {
      if (!box.hidden && opener === from) return leave();
      const { left, bottom } = from.getBoundingClientRect();
      opener = from;
      below = { left, bottom };
      shownKey = "";
      content.replaceChildren();
      box.hidden = false;
      layer.set(false);
      layer.set(true);
      update();
      if (!box.hidden) box.focus({ preventScroll: true });
    },
    close,
    update,
  };
}
