import type { Workspace } from "../board/workspace";
import type { Controller } from "../canvas/controller";
import { $, setHidden, setText } from "../dom";
import { t } from "../i18n";
import type { WritingPhase } from "./writing";

type Options = {
  shared: () => boolean;
  moderating: () => boolean;
  /** A participant sees `phase` for the first time since this page was opened. */
  began: (phase: WritingPhase) => void;
};

/** Private writing in the strip, the button that ends it, and the message once it is over. */
export function setupWriting(workspace: Workspace, controller: Controller, options: Options): { render: () => void } {
  const writingBar = $<HTMLElement>("#writing");
  const writingText = $<HTMLElement>("#writing-text");
  const writingShort = $<HTMLElement>("#writing-short");
  const writingEnd = $<HTMLButtonElement>("#writing-end");
  writingEnd.addEventListener("click", () => workspace.facilitation.endWriting());

  /** The phase at the last update, to tell people when it ends. */
  let lastPhase: { board: string; id: string } | undefined;
  const render = (): void => {
    const phase = options.shared() ? workspace.facilitation.writing : undefined;
    const on = options.moderating();
    setHidden(writingBar, !phase);
    setHidden(writingEnd, !phase || !on);
    if (phase) {
      setText(writingText, on ? t("Private writing") : t("Your changes stay private until the moderator shows everyone's notes"));
      setText(writingShort, on ? t("Private writing") : t("Only you see your notes"));
    }
    const board = workspace.current.id;
    if (lastPhase?.board === board && !phase) {
      controller.notify(on ? t("Everyone's notes are shown now. Guide ▾ has Spread out notes") : t("Everyone's notes are shown now"));
    }
    if (phase && !on && lastPhase?.id !== phase.id) options.began(phase);
    lastPhase = phase ? { board, id: phase.id } : undefined;
  };

  return { render };
}
