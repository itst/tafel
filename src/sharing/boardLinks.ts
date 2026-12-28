import { parseDraftLink } from "../../shared/drafts";
import { BOARD_ID } from "../../shared/protocol";
import type { Controller } from "../canvas/controller";
import { t } from "../i18n";
import { setupJoinDialog } from "./joinDialog";
import { syncAvailable } from "./sync";
import { completed, type Workspace } from "../board/workspace";

const INSECURE_DRAFT = t("Boards from an assistant need an HTTPS address. Open the link with https:// instead of http://.");
const INCOMPLETE_DRAFT = t("This link is incomplete. Copy the whole link from your assistant.");
const DRAFT_MESSAGES = {
  kept: t("The draft has changed. Your own version is still in the Boards menu."),
  missing: t("This draft has expired or been removed. Ask your assistant for a new one."),
  unreachable: t("The draft could not be loaded. Check your connection and open the link again."),
};

const boardFromHash = (): string | null => {
  const id = new URLSearchParams(location.hash.slice(1)).get("board");
  return id && BOARD_ID.test(id) ? id : null;
};

export type BoardLinks = {
  /** Opens what the address names, if that is not open already. */
  handle: () => Promise<void>;
  /** Puts the open board into the address, unless someone is about to join the one there. */
  sync: () => void;
};

/** `#board=` and `#draft=` links, and the address of the page. */
export function setupBoardLinks(workspace: Workspace, controller: Controller): BoardLinks {
  /** Puts the open board into the address, or nothing if it is not shared. */
  const showOpenBoard = (): void => {
    const hash = workspace.current.keys ? `#board=${workspace.current.id}` : "";
    if (location.hash !== hash) history.replaceState(null, "", hash || location.pathname + location.search);
  };
  const join = setupJoinDialog(workspace, controller, showOpenBoard);

  /** Opens the board behind an assistant's link. */
  const openDraftLink = async (link: string): Promise<void> => {
    join.close();
    const ref = parseDraftLink(link);
    if (!ref) return controller.notify(INCOMPLETE_DRAFT);
    if (!syncAvailable()) return controller.notify(INSECURE_DRAFT);
    controller.finishEditing();
    const result = await workspace.openDraft(ref);
    if (result === "created" || result === "kept") controller.viewport.fitToContent();
    if (result !== "created" && result !== "reopened") controller.notify(DRAFT_MESSAGES[result]);
  };
  let openingDraft: Promise<unknown> = Promise.resolve();

  /** Opens what the address names. A draft's key leaves the address at once, so nobody reads it there while an earlier draft still loads. */
  const handle = async (): Promise<void> => {
    const { hash } = location;
    if (hash.startsWith("#draft=")) {
      showOpenBoard();
      openingDraft = openingDraft.then(() => completed(openDraftLink(hash))).catch((error: unknown) => {
        console.error("Tafel could not open the draft", error);
        controller.notify(DRAFT_MESSAGES.unreachable);
      });
      return;
    }
    const id = boardFromHash();
    if (!id || id === workspace.current.id) return;
    if (!workspace.has(id)) join.open(id);
    else if (!(await completed(workspace.open(id)))) showOpenBoard();
  };
  window.addEventListener("hashchange", () => void handle());

  return {
    handle,
    sync: () => {
      if (!join.joining) showOpenBoard();
    },
  };
}
