import { $, frameOptions, setHidden, setText } from "./dom";
import { t, tn } from "./i18n";
import { setupRanking } from "./ranking";
import type { Renderer, VoteView } from "./render";
import { read, write } from "./storage";
import { MAX_VOTES_PER_PERSON, normalizeSettings, votableIds, votesUsed } from "./voting";
import type { Voting } from "./votingDoc";
import type { Workspace } from "./workspace";

const HIDDEN_KEY_PREFIX = "tafel:hidden-results:";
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

/**
 * Voting: its part of the strip, the round dialog, the vote controls and totals on the board, and the ranking.
 * `openDialog` starts a round; `update` shows the current state, and `schedule` asks for the next batched update.
 */
export function setupVoting(
  workspace: Workspace,
  renderer: Renderer,
  schedule: () => void,
  viewedFrame: () => string | undefined = () => undefined,
): { openDialog: () => void; update: (shared: boolean, moderating: boolean) => void } {
  const strip = $<HTMLElement>("#vote");
  const votesLeft = $<HTMLElement>("#votes-left");
  const votesDots = $<HTMLElement>("#votes-dots");
  const votesLeftText = $<HTMLElement>("#votes-left-text");
  const progress = $<HTMLElement>("#voting-progress");
  const endButton = $<HTMLButtonElement>("#voting-end");
  const endedText = $<HTMLElement>("#vote-ended");
  const rankingButton = $<HTMLButtonElement>("#ranking-button");
  const dismissButton = $<HTMLButtonElement>("#vote-dismiss");
  const resultsItem = $<HTMLButtonElement>("#results-item");
  const boardsButton = $<HTMLButtonElement>("#boards-button");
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
  let shownRound: string | undefined;
  /** The round this person saw end and has not dismissed. */
  let endedRound: string | undefined;
  /** The item whose − and + a finger opened; the others show only a button or a count. */
  let openControl: string | undefined;
  let votesKey = "";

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
      shownRound = endedRound = undefined;
      ranking.close();
    }
    return voting;
  };

  const ranking = setupRanking({
    results: () => bind().results,
    items: () => store.items,
    moderating: () => state.moderating,
    isHidden: (round) => hidden.has(round),
    toggleHidden(round) {
      const existing = new Set(bind().results.map((result) => result.round));
      const next = new Set([...hidden].filter((id) => existing.has(id)));
      if (hidden.has(round)) next.delete(round);
      else next.add(round);
      hidden = next;
      writeHidden(hiddenBoard, hidden);
      schedule();
    },
    remove(round) {
      bind().deleteResult(round);
      schedule();
    },
  });

  // The round dialog

  votesField.max = String(MAX_VOTES_PER_PERSON);
  const syncStacking = (): void => {
    stackingField.closest("label")!.hidden = !(votesField.valueAsNumber > 1);
  };
  votesField.addEventListener("input", syncStacking);
  const openDialog = (): void => {
    form.reset();
    scopeField.replaceChildren(...frameOptions(store.items));
    scopeField.value = viewedFrame() ?? "";
    syncStacking();
    dialog.returnValue = "";
    dialog.showModal();
  };
  dialog.addEventListener("close", () => {
    const voting = bind();
    if (dialog.returnValue !== "start" || !state.moderating || voting.round || workspace.facilitation.writing) return;
    const scope = scopeField.value || undefined;
    const settings = normalizeSettings({ votesPerPerson: votesField.valueAsNumber, allowStacking: stackingField.checked });
    voting.start({ ...settings, ...(scope ? { scope } : {}) }, Date.now());
    schedule();
  });

  // The strip and the Boards menu

  endButton.addEventListener("click", () => {
    if (state.moderating) bind().end(Date.now());
    schedule();
  });
  rankingButton.addEventListener("click", () => ranking.toggle(rankingButton));
  resultsItem.addEventListener("click", () => ranking.toggle(boardsButton));
  dismissButton.addEventListener("click", () => {
    endedRound = undefined;
    ranking.close();
    schedule();
  });

  // Vote controls and totals on the board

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
  const totals = renderer.voteResultLayer;
  totals.addEventListener("pointerdown", (e) => {
    if (e.button === 0) e.stopPropagation();
  });
  totals.addEventListener("click", (e) => {
    const total = (e.target as Element).closest("[data-vote-badge]");
    if (total) ranking.toggle(total);
  });
  for (const type of ["click", "dblclick", "contextmenu"]) {
    for (const part of [layer, totals]) part.addEventListener(type, (e) => e.stopPropagation());
  }

  // Rendering

  const setVotes = (view: VoteView, key: string): void => {
    if (key === votesKey) return;
    votesKey = key;
    renderer.setVotes(view);
  };

  const renderVotesLeft = (left: number, total: number): void => {
    setText(votesLeftText, left === 0 ? t("All votes used") : tn(left, "1 vote left", "{count} votes left"));
    const dots = total > MAX_VOTE_DOTS ? 0 : total;
    if (votesDots.childElementCount !== dots) votesDots.replaceChildren(...Array.from({ length: dots }, () => document.createElement("span")));
    [...votesDots.children].forEach((dot, i) => dot.classList.toggle("used", i < total - left));
  };

  const update = (shared: boolean, moderating: boolean): void => {
    state = { shared, moderating };
    const voting = bind();
    const round = shared ? voting.round : undefined;
    const results = shared ? voting.results : [];
    if (round?.id !== shownRound) {
      openControl = undefined;
      endedRound = round ? undefined : shownRound;
      shownRound = round?.id;
    }
    if (workspace.facilitation.writing || !results.some((result) => result.round === endedRound)) endedRound = undefined;

    const ended = endedRound !== undefined;
    setHidden(strip, !round && !ended);
    setHidden(votesLeft, !round);
    setHidden(progress, !round || !moderating);
    setHidden(endButton, !round || !moderating);
    for (const part of [endedText, rankingButton, dismissButton]) setHidden(part, !ended);
    setHidden(resultsItem, results.length === 0);
    if (!shared) {
      ranking.close();
      setVotes({}, "");
      return;
    }

    const items = store.items;
    let view: VoteView = {};
    let viewKey = "";
    if (round) {
      const votable = votableIds(items, round.scope);
      const ballot = voting.ballot(workspace.voterId(round.id));
      const own = ballot?.votes ?? {};
      const left = Math.max(0, round.votesPerPerson - votesUsed(ballot, votable));
      renderVotesLeft(left, round.votesPerPerson);
      view = { round: { votable, own, left, open: openControl } };
      viewKey = JSON.stringify([round.id, [...votable], own, left, openControl]);
      if (moderating) {
        const { done } = voting.progress();
        const present = store.peers.length + 1;
        setText(progress, t("{done} of {total} done", { done, total: Math.max(present, done) }));
      }
    }

    const newest = results.at(-1);
    if (newest && !hidden.has(newest.round)) {
      view.result = newest;
      viewKey += JSON.stringify([newest.round, newest.totals]);
    }
    setVotes(view, viewKey);
    ranking.update();
  };

  return { openDialog, update };
}
