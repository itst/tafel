import { $, setHidden, setText } from "../dom";
import { expiryMessage, expiryWarning } from "./expiry";
import { locale, tn } from "../i18n";
import type { ServerConfig } from "./sync";
import { AWAY_NOTICE_MS, awaySince, statusNotice, type Away } from "./syncStatus";
import type { Workspace } from "../board/workspace";

const EXPIRY_DATE = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
const EXPIRY_CHECK_MS = 60 * 60 * 1000;

/** What the bar's buttons do; the share dialog has both. */
export type ShareActions = { open: () => void; openAgain: () => void };

export type ServerNotices = {
  /** Draws the bar for the open board as it is now. */
  render: () => void;
  /** What the relay said about itself; draws the bar again. */
  configure: (config: ServerConfig) => void;
};

/** The bar with what is wrong with the connection, the operator's notice, when the board will be deleted, and that a draft is only in this browser. */
export function setupServerNotices(workspace: Workspace, share: ShareActions): ServerNotices {
  const noticeBar = $<HTMLElement>("#server-notice");
  const noticeText = $<HTMLElement>("#server-notice-text");
  const expiryLine = $<HTMLElement>("#server-expiry");
  const statusLine = $<HTMLElement>("#server-status");
  const statusText = $<HTMLElement>("#server-status-text");
  const statusShare = $<HTMLButtonElement>("#server-status-share");
  const draftLine = $<HTMLElement>("#draft-notice");
  let config: ServerConfig = {};
  let away: Away | undefined;
  let awayTimer: ReturnType<typeof setTimeout> | undefined;
  /** In words, what is wrong with the connection of a shared board; a short interruption is checked again once it is a long one. */
  const renderStatusLine = (): void => {
    clearTimeout(awayTimer);
    away = awaySince(away, workspace.current.id, workspace.status, Date.now());
    const waited = away ? Date.now() - away.at : 0;
    const notice = statusNotice(workspace.status, waited);
    setText(statusText, notice?.text ?? "");
    setHidden(statusShare, !notice?.shareAgain);
    setHidden(statusLine, !notice);
    noticeBar.toggleAttribute("data-alert", notice !== undefined);
    if (away && !notice) awayTimer = setTimeout(render, AWAY_NOTICE_MS - waited);
  };
  /** The connection trouble and the operator's notice, on shared boards; the bar shows only while one of its lines does. */
  const render = (): void => {
    renderStatusLine();
    const notice = workspace.current.keys ? config.notice : undefined;
    setText(noticeText, notice ?? "");
    if (noticeText.title !== (notice ?? "")) noticeText.title = notice ?? "";
    setHidden(noticeText, !notice);
    const deletion = workspace.current.keys ? expiryWarning(workspace.lastServerChange, config.boardRetentionDays, Date.now()) : undefined;
    const warning = deletion === undefined ? "" : expiryMessage(deletion, Date.now(), (time) => EXPIRY_DATE.format(time));
    setText(expiryLine, warning);
    if (expiryLine.title !== warning) expiryLine.title = warning;
    setHidden(expiryLine, !warning);
    setHidden(draftLine, !workspace.draftNotice);
    setHidden(noticeBar, [...noticeBar.children].every((line) => (line as HTMLElement).hidden));
  };
  setInterval(render, EXPIRY_CHECK_MS);
  statusShare.addEventListener("click", share.openAgain);
  $<HTMLButtonElement>("#draft-share").addEventListener("click", share.open);
  $<HTMLButtonElement>("#draft-close").addEventListener("click", () => void workspace.closeDraftNotice());
  return {
    render,
    configure: (answer) => {
      config = answer;
      render();
    },
  };
}

/** Links to the privacy policy of whoever runs the relay, wherever the page has a place for it. */
function showPrivacyPolicy(address: string): void {
  for (const paragraph of document.querySelectorAll<HTMLElement>(".privacy-policy")) {
    paragraph.querySelector("a")!.href = address;
    paragraph.hidden = false;
  }
}

/** What the relay says about itself in Help and the dialogs: label, retention, the operator's notice, the privacy policy. */
export function showServerDetails({ boardRetentionDays, label, notice, privacyUrl }: ServerConfig): void {
  for (const paragraph of document.querySelectorAll<HTMLElement>(".operator-notice")) {
    setText(paragraph, notice ?? "");
    setHidden(paragraph, !notice);
  }
  if (privacyUrl) showPrivacyPolicy(privacyUrl);
  if (label) {
    $<HTMLElement>("#help-version-label").textContent = label;
    $<HTMLElement>("#help-version").hidden = false;
  }
  if (boardRetentionDays === undefined) return;
  $<HTMLElement>("#help-retention-days").textContent = tn(boardRetentionDays, "1 day", "{count} days");
  $<HTMLElement>("#help-retention").hidden = false;
}
