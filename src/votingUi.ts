import { $, frameOptions, setHidden, setText } from "./dom";
import { read, write } from "./storage";
import { frameTitle } from "./frameIndex";
import { hasText, type Item } from "./model";
import type { Renderer, VoteView } from "./render";
import { MAX_VOTES_PER_PERSON, normalizeSettings, ranked, votableIds, votesUsed, type VoteResult } from "./voting";
import type { Voting } from "./votingDoc";
import { offerPanel, type SidePanels } from "./sidePanels";
import type { Workspace } from "./workspace";
import { locale, t, tn } from "./i18n";

const HIDDEN_KEY_PREFIX = "tafel:hidden-results:";
const LABEL_CHARS = 60;
/** More votes than this are only counted in the strip, since their dots would leave no room for the text. */
const MAX_VOTE_DOTS = 5;

function readHidden(boardId: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(read(HIDDEN_KEY_PREFIX + boardId) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function writeHidden(boardId: string, hidden: ReadonlySet<string>): void {
  write(HIDDEN_KEY_PREFIX + boardId, hidden.size ? JSON.stringify([...hidden]) : undefined);
}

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

const votesText = (n: number): string => tn(n, "1 vote", "{count} votes");

/**
 * The voting panel, the round dialog and the vote controls on the board. Returns the update function; `schedule`
 * asks for the next batched update.
 */
export function setupVotingPanel(
  workspace: Workspace,
  renderer: Renderer,
  schedule: () => void,
  sidePanels: SidePanels,
  viewedFrame: () => string | undefined = () => undefined,
): (shared: boolean, moderating: boolean) => void {
  const panel = $<HTMLElement>("#voting-panel");
  const heading = $<HTMLButtonElement>("#voting-heading");
  const body = $<HTMLElement>("#voting-body");
  const roundSection = $<HTMLElement>("#voting-round");
  const used = $<HTMLElement>("#voting-used");
  const progress = $<HTMLElement>("#voting-progress");
  const endButton = $<HTMLButtonElement>("#voting-end");
  const startButton = $<HTMLButtonElement>("#voting-start");
  const resultList = $<HTMLOListElement>("#voting-results");
  const dialog = $<HTMLDialogElement>("#vote-dialog");
  const form = $<HTMLFormElement>("#vote-dialog form");
  const votesField = form.elements.namedItem("votes") as HTMLInputElement;
  const stackingField = form.elements.namedItem("stacking") as HTMLInputElement;
  const scopeField = form.elements.namedItem("scope") as HTMLSelectElement;
  const votesLeft = $<HTMLButtonElement>("#votes-left");
  const votesDots = $<HTMLElement>("#votes-dots");
  const votesLeftText = $<HTMLElement>("#votes-left-text");
  const store = workspace.store;

  let state = { shared: false, moderating: false };
  let bound: { voting: Voting; off: () => void } | undefined;
  let hiddenBoard = "";
  let hidden = new Set<string>();
  let collapsed = false;
  let shownRound: string | undefined;
  /** The item whose − and + a finger opened; the others show only a button or a count. */
  let openControl: string | undefined;
  let votesKey = "";
  let resultsKey = "";
  const openResults = new Set<string>();

  /** `workspace.facilitation.voting` is a new object after a board switch, so listen to the current one. */
  const bind = (): Voting => {
    const voting = workspace.facilitation.voting;
    if (bound?.voting !== voting) {
      bound?.off();
      bound = { voting, off: voting.onChange(schedule) };
    }
    if (hiddenBoard !== store.boardId) {
      hiddenBoard = store.boardId;
      hidden = readHidden(hiddenBoard);
      openResults.clear();
    }
    return voting;
  };

  // The round dialog

  votesField.max = String(MAX_VOTES_PER_PERSON);
  const syncStacking = (): void => {
    stackingField.closest("label")!.hidden = !(votesField.valueAsNumber > 1);
  };
  votesField.addEventListener("input", syncStacking);
  startButton.addEventListener("click", () => {
    form.reset();
    scopeField.replaceChildren(...frameOptions(store.items));
    scopeField.value = viewedFrame() ?? "";
    syncStacking();
    dialog.returnValue = "";
    dialog.showModal();
  });
  dialog.addEventListener("close", () => {
    const voting = bind();
    if (dialog.returnValue !== "start" || !state.moderating || voting.round || workspace.facilitation.writing) return;
    const scope = scopeField.value || undefined;
    const settings = normalizeSettings({ votesPerPerson: votesField.valueAsNumber, allowStacking: stackingField.checked });
    voting.start({ ...settings, ...(scope ? { scope } : {}) }, Date.now());
    schedule();
  });

  // Panel actions

  heading.addEventListener("click", () => {
    collapsed = !collapsed;
    schedule();
  });
  endButton.addEventListener("click", () => {
    if (state.moderating) bind().end(Date.now());
    schedule();
  });
  resultList.addEventListener("click", (e) => {
    const button = (e.target as Element).closest<HTMLButtonElement>("button[data-round]");
    const round = button?.dataset.round;
    if (!button || !round) return;
    if (button.dataset.action === "delete") {
      if (state.moderating && confirm(t("Delete this result for everyone? This can't be undone."))) bind().deleteResult(round);
    } else {
      const existing = new Set(bind().results.map((result) => result.round));
      const next = new Set([...hidden].filter((id) => existing.has(id)));
      if (hidden.has(round)) next.delete(round);
      else next.add(round);
      hidden = next;
      writeHidden(hiddenBoard, hidden);
    }
    schedule();
  });
  resultList.addEventListener(
    "toggle",
    (e) => {
      const details = e.target as HTMLDetailsElement;
      const round = details.dataset.round;
      if (!round) return;
      if (details.open) openResults.add(round);
      else openResults.delete(round);
      schedule();
    },
    true,
  );

  // Vote controls on the board

  const layer = renderer.voteControlLayer;
  layer.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    const target = e.target as Element;
    const control = target.closest<SVGGElement>("[data-vote-item]");
    const itemId = control?.getAttribute("data-vote-item");
    const voting = bind();
    const round = voting.round;
    if (!itemId || !round || !state.shared) return;
    e.preventDefault();
    const voter = workspace.voterId(round.id);
    openControl = itemId;
    if (target.closest("[data-vote-open]")) return schedule();
    if (target.closest("[data-vote-remove]") || e.shiftKey) voting.retract(voter, itemId);
    else voting.cast(voter, itemId);
    schedule();
  });
  for (const type of ["click", "dblclick", "contextmenu"]) layer.addEventListener(type, (e) => e.stopPropagation());

  // Rendering

  const resultEntry = (result: VoteResult, newest: boolean, items: Item[], byId: Map<string, Item>): HTMLLIElement => {
    const li = element("li");
    const details = element("details");
    details.dataset.round = result.round;
    details.open = openResults.has(result.round);
    const time = new Date(result.endedAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
    const scopeItem = result.scope !== undefined ? byId.get(result.scope) : undefined;
    const scope = result.scope === undefined ? t("Whole board") : scopeItem?.kind === "frame" ? frameTitle(scopeItem) : t("Deleted frame");
    const total = Object.values(result.totals).reduce((sum, n) => sum + n, 0);
    const summary = element("summary");
    summary.append(element("span", time, "result-time"), element("span", `${scope} · ${votesText(total)}`, "result-meta"));
    details.append(summary);
    if (details.open) {
      const rows = ranked(result, items);
      const list = element("ol", "", "ranked");
      list.append(
        ...rows.map((row) => {
          const entry = element("li");
          entry.append(element("span", itemLabel(byId.get(row.id)!), "ranked-label"), element("span", String(row.votes), "ranked-votes"));
          return entry;
        }),
      );
      details.append(rows.length ? list : element("p", t("No votes on existing elements."), "hint"));
    }
    const actions = element("div", "", "result-actions");
    if (newest) {
      const toggle = element("button", hidden.has(result.round) ? t("Show on board") : t("Hide on board"));
      toggle.type = "button";
      toggle.dataset.round = result.round;
      toggle.dataset.action = "toggle";
      actions.append(toggle);
    }
    if (state.moderating) {
      const remove = element("button", t("Delete"), "danger");
      remove.type = "button";
      remove.dataset.round = result.round;
      remove.dataset.action = "delete";
      actions.append(remove);
    }
    if (actions.childElementCount) details.append(actions);
    li.append(details);
    return li;
  };

  const renderResults = (results: VoteResult[], items: Item[]): void => {
    const newestFirst = [...results].reverse();
    const byId = new Map(items.map((item) => [item.id, item]));
    const key = JSON.stringify([
      state.moderating,
      newestFirst.map((r) => [r.round, r.endedAt, r.scope, r.totals, hidden.has(r.round), openResults.has(r.round)]),
      newestFirst.map((r) => {
        const scopeItem = r.scope !== undefined ? byId.get(r.scope) : undefined;
        return scopeItem?.kind === "frame" ? frameTitle(scopeItem) : "";
      }),
      newestFirst.filter((r) => openResults.has(r.round)).map((r) => ranked(r, items).map((row) => [row.votes, itemLabel(byId.get(row.id)!)])),
    ]);
    if (key === resultsKey) return;
    resultsKey = key;
    resultList.replaceChildren(...newestFirst.map((result, i) => resultEntry(result, i === 0, items, byId)));
  };

  const setVotes = (view: VoteView, key: string): void => {
    if (key === votesKey) return;
    votesKey = key;
    renderer.setVotes(view);
  };

  const renderVotesLeft = (left: number, total: number): void => {
    setText(votesLeftText, left === 0 ? t("All votes used") : tn(left, "1 vote left", "{count} votes left"));
    const dots = total > MAX_VOTE_DOTS ? 0 : total;
    if (votesDots.childElementCount !== dots) votesDots.replaceChildren(...Array.from({ length: dots }, () => element("span")));
    [...votesDots.children].forEach((dot, i) => dot.classList.toggle("used", i < total - left));
  };

  return (shared, moderating) => {
    state = { shared, moderating };
    const voting = bind();
    if (!shared) {
      setHidden(panel, true);
      setHidden(votesLeft, true);
      offerPanel(sidePanels, "voting", false);
      if (dialog.open) dialog.close("cancel");
      setVotes({}, "");
      return;
    }
    const items = store.items;
    const round = voting.round;
    const results = voting.results;
    if (round && round.id !== shownRound) collapsed = false;
    if (round?.id !== shownRound) openControl = undefined;
    shownRound = round?.id;
    if (dialog.open && (!moderating || round)) dialog.close("cancel");

    const { small } = sidePanels;
    const offered = moderating || round !== undefined || results.length > 0;
    const bodyShown = small || !collapsed;
    offerPanel(sidePanels, "voting", offered);
    setHidden(panel, !offered || (small && sidePanels.shown !== "voting"));
    setHidden(votesLeft, !small || !round);
    setHidden(body, !bodyShown);
    if (heading.getAttribute("aria-expanded") !== String(bodyShown)) heading.setAttribute("aria-expanded", String(bodyShown));
    setHidden(startButton, !moderating || round !== undefined);
    const writing = workspace.facilitation.writing !== undefined;
    if (startButton.disabled !== writing) startButton.disabled = writing;
    const startTitle = writing ? t("Voting starts after private writing: votes would stay private too") : "";
    if (startButton.title !== startTitle) startButton.title = startTitle;
    setHidden(roundSection, !round);

    let view: VoteView = {};
    let viewKey = "";
    if (round) {
      const votable = votableIds(items, round.scope);
      const ballot = voting.ballot(workspace.voterId(round.id));
      const usedVotes = votesUsed(ballot, votable);
      setText(used, t("{used} of {total} votes used", { used: usedVotes, total: round.votesPerPerson }));
      const own = ballot?.votes ?? {};
      const left = Math.max(0, round.votesPerPerson - usedVotes);
      renderVotesLeft(left, round.votesPerPerson);
      view = { round: { votable, own, left, open: openControl } };
      viewKey = JSON.stringify([round.id, [...votable], own, left, openControl]);
      if (moderating) {
        const { done } = voting.progress();
        const present = store.peers.length + 1;
        setText(progress, t("{done} of {total} done", { done, total: Math.max(present, done) }));
      }
    }
    setHidden(progress, !round || !moderating);
    setHidden(endButton, !round || !moderating);

    const newest = results.at(-1);
    if (newest && !hidden.has(newest.round)) {
      view.result = newest;
      viewKey += JSON.stringify([newest.round, newest.totals]);
    }
    setVotes(view, viewKey);
    renderResults(results, items);
  };
}
