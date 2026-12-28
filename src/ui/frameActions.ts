import { frameOutline } from "../board/frameIndex";
import { frameBox } from "../board/model";
import type { Workspace } from "../board/workspace";
import type { Controller } from "../canvas/controller";
import { $ } from "../dom";
import { t } from "../i18n";
import { read, write } from "../storage";

const TOLD_KEY = "tafel:frames-moved-alone";

type Options = {
  moderating: () => boolean;
  /** The frame people arrive at. */
  startId: () => string | undefined;
  titleOf: (id: string) => string;
  /** Closes the panel where it covers the board. */
  close: () => void;
};

export type FrameActions = {
  /** Which buttons show, for a list of `count` frames. */
  render: (count: number) => void;
  /** Says on the button where it brings everyone: to the frame `title`, or to what this person sees. */
  renderTarget: (title: string | undefined) => void;
};

/** What clicks in the Frames panel do: going to a frame, where people arrive, hiding and showing, bringing everyone. */
export function setupFrameActions(workspace: Workspace, controller: Controller, options: Options): FrameActions {
  const { store } = workspace;
  const list = $<HTMLOListElement>("#frames-list");
  const showAll = $<HTMLButtonElement>("#frames-show-all");
  const bring = $<HTMLElement>("#frames-bring");
  const bringButton = $<HTMLButtonElement>("#frames-bring button");

  const toggleStart = (id: string): void => {
    const cleared = id === options.startId();
    workspace.facilitation.settings.setStart(cleared ? undefined : id);
    const title = options.titleOf(id);
    controller.notify(cleared ? t("People who join now arrive at the first frame") : t("People who join now arrive at “{title}”", { title }));
  };

  /** Tells a moderator once that going to a frame leaves the group where it is. */
  const tellMovedAlone = (): void => {
    if (read(TOLD_KEY)) return;
    write(TOLD_KEY, "told");
    controller.notify(t("Only you moved. “Bring everyone here” brings the group."));
  };

  /** Brings everyone to the frame this person is at, or to what they see when that is no frame. */
  const bringEveryone = (): void => {
    const { viewport } = controller;
    const id = viewport.frameInView();
    const item = id ? store.find(id) : undefined;
    if (item?.kind === "frame") {
      const { title } = frameOutline([item])[0]!;
      workspace.facilitation.gather(frameBox(item), true);
      controller.notify(
        store.hiddenFrames.has(item.id)
          ? t("Everyone is at “{title}”, but it is still hidden from participants", { title })
          : t("You brought everyone to “{title}”", { title }),
      );
    } else {
      workspace.facilitation.gather(viewport.visibleWorldBox());
      controller.notify(t("You centered everyone here"));
    }
    options.close();
  };

  list.addEventListener("click", (e) => {
    const start = (e.target as Element).closest<HTMLButtonElement>("button[data-start]")?.dataset.start;
    if (start) return toggleStart(start);
    const hide = (e.target as Element).closest<HTMLButtonElement>("button[data-hide]")?.dataset.hide;
    if (hide) return workspace.facilitation.settings.setHidden(hide, !store.hiddenFrames.has(hide));
    const id = (e.target as Element).closest<HTMLButtonElement>("button[data-id]")?.dataset.id;
    const item = id ? store.find(id) : undefined;
    if (item?.kind !== "frame") return;
    controller.viewport.goToFrame(item);
    if (options.moderating()) tellMovedAlone();
    else options.close();
  });
  bringButton.addEventListener("click", bringEveryone);
  showAll.addEventListener("click", () => workspace.facilitation.settings.showAll());

  return {
    render: (count) => {
      showAll.hidden = !options.moderating() || store.hiddenFrames.size === 0;
      bring.hidden = !options.moderating() || count === 0;
    },
    renderTarget: (title) => {
      bringButton.title = title === undefined ? t("Bring everyone to what you see now") : t("Bring everyone to “{title}”", { title });
    },
  };
}
