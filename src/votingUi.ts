import { frameItems, frameTitle } from "./frameIndex";
import { hasText, type Item } from "./model";
import type { Renderer, VoteView } from "./render";
import { MAX_VOTES_PER_PERSON, normalizeSettings, ranked, votableIds, votesUsed, type VoteResult } from "./voting";
import type { Voting } from "./votingDoc";
import type { Workspace } from "./workspace";

const HIDDEN_KEY_PREFIX = "tafel:hidden-results:";
const LABEL_CHARS = 60;

export const $ = <T extends Element>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
};

/** Sets text only when it differs, so unchanged updates leave the DOM alone. */
export const setText = (el: Element, text: string): void => {
  if (el.textContent !== text) el.textContent = text;
};

export const setHidden = (el: HTMLElement, hidden: boolean): void => {
  if (el.hidden !== hidden) el.hidden = hidden;
};

function readHidden(boardId: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(HIDDEN_KEY_PREFIX + boardId) ?? "[]");
    return new Set(Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function writeHidden(boardId: string, hidden: ReadonlySet<string>): void {
  try {
    if (hidden.size) localStorage.setItem(HIDDEN_KEY_PREFIX + boardId, JSON.stringify([...hidden]));
    else localStorage.removeItem(HIDDEN_KEY_PREFIX + boardId);
  } catch {
    return;
  }
}

/** How an item is named in a ranked list: its text (first 60 characters, whitespace collapsed), or "Image". */
export function itemLabel(item: Item): string {
  if (item.kind === "image") return "Image";
  const text = hasText(item) ? item.text.replace(/\s+/g, " ").trim().slice(0, LABEL_CHARS) : "";
  return text || (item.kind === "sticky" ? "Sticky note" : item.kind === "shape" ? "Shape" : "Element");
}

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", className = ""): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
};

const votesText = (n: number): string => (n === 1 ? "1 vote" : `${n} votes`);

/**
 * The voting panel, the round dialog and the vote controls on the board. Returns the update function; `schedule`
 * asks for the next batched update.
 */
export function setupVotingPanel(
  workspace: Workspace,
  renderer: Renderer,
  schedule: () => void,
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
  const store = workspace.store;

  let state = { shared: false, moderating: false };
  let bound: { voting: Voting; off: () => void } | undefined;
  let hiddenBoard = "";
  let hidden = new Set<string>();
  let collapsed = false;
  let shownRound: string | undefined;
  let votesKey = "";
  let resultsKey = "";
  const openResults = new Set<string>();

  /** `workspace.voting` is a new object after a board switch, so listen to the current one. */
  const bind = (): Voting => {
    const voting = workspace.voting;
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
    const whole = element("option", "Whole board");
    whole.value = "";
    scopeField.replaceChildren(
      whole,
      ...frameItems(store.items).map((frame) => {
        const option = element("option", frameTitle(frame));
        option.value = frame.id;
        return option;
      }),
    );
    syncStacking();
    dialog.returnValue = "";
    dialog.showModal();
  });
  dialog.addEventListener("close", () => {
    const voting = bind();
    if (dialog.returnValue !== "start" || !state.moderating || voting.round) return;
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
      if (state.moderating && confirm("Delete this result for everyone? This can't be undone.")) bind().deleteResult(round);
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
    const time = new Date(result.endedAt).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" });
    const scopeItem = result.scope !== undefined ? byId.get(result.scope) : undefined;
    const scope = result.scope === undefined ? "Whole board" : scopeItem?.kind === "frame" ? frameTitle(scopeItem) : "Deleted frame";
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
      details.append(rows.length ? list : element("p", "No votes on existing elements.", "hint"));
    }
    const actions = element("div", "", "result-actions");
    if (newest) {
      const toggle = element("button", hidden.has(result.round) ? "Show on board" : "Hide on board");
      toggle.type = "button";
      toggle.dataset.round = result.round;
      toggle.dataset.action = "toggle";
      actions.append(toggle);
    }
    if (state.moderating) {
      const remove = element("button", "Delete", "danger");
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

  return (shared, moderating) => {
    state = { shared, moderating };
    const voting = bind();
    if (!shared) {
      setHidden(panel, true);
      if (dialog.open) dialog.close("cancel");
      setVotes({}, "");
      return;
    }
    const items = store.items;
    const round = voting.round;
    const results = voting.results;
    if (round && round.id !== shownRound) collapsed = false;
    shownRound = round?.id;
    if (dialog.open && (!moderating || round)) dialog.close("cancel");

    setHidden(panel, !(moderating || round || results.length > 0));
    setHidden(body, collapsed);
    if (heading.getAttribute("aria-expanded") !== String(!collapsed)) heading.setAttribute("aria-expanded", String(!collapsed));
    setHidden(startButton, !moderating || round !== undefined);
    setHidden(roundSection, !round);

    let view: VoteView = {};
    let viewKey = "";
    if (round) {
      const votable = votableIds(items, round.scope);
      const ballot = voting.ballot(workspace.voterId(round.id));
      const usedVotes = votesUsed(ballot, votable);
      setText(used, `${usedVotes} of ${round.votesPerPerson} votes used`);
      const own = ballot?.votes ?? {};
      const left = Math.max(0, round.votesPerPerson - usedVotes);
      view = { round: { votable, own, left } };
      viewKey = JSON.stringify([round.id, [...votable], own, left]);
      if (moderating) {
        const { done } = voting.progress();
        const present = store.peers.length + 1;
        setText(progress, `${done} of ${Math.max(present, done)} done`);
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
