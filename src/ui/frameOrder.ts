import type { FrameEntry } from "../board/frameIndex";
import { t } from "../i18n";

/** Within this distance (px) of the list's upper or lower edge, a drag toward that edge scrolls it. */
const SCROLL_EDGE = 24;
const SCROLL_STEP = 8;

export type FrameOrderHost = {
  /** The entries as the list shows them. */
  entries(): readonly FrameEntry[];
  /** Whether this person may sort. */
  allowed(): boolean;
  /** Puts frame `id` before its sibling `before`, or last among its siblings. */
  move(id: string, before: string | undefined): void;
  /** After a press on a handle ended, with or without a move: the list may be drawn again. */
  done(): void;
};

/** The grip an entry is dragged by. For pointers only: with the keyboard, the entry itself takes Alt and the arrow keys. */
export function frameHandle(): HTMLSpanElement {
  const handle = document.createElement("span");
  handle.className = "frame-handle";
  handle.title = t("Drag to change the order (or Alt ↑ / ↓)");
  handle.setAttribute("aria-hidden", "true");
  return handle;
}

const siblingsOf = (entries: readonly FrameEntry[], id: string): string[] => {
  const moved = entries.find((entry) => entry.id === id);
  return moved ? entries.filter((entry) => entry.parent === moved.parent).map((entry) => entry.id) : [];
};

/**
 * Sorting the Frames panel's `list`, by dragging an entry's handle or with Alt and the arrow keys on an entry. A frame
 * only moves among the frames listed beside it and takes its inner frames along. While `dragging`, the list must not
 * be drawn again, since the drag is measured against its rows.
 */
export function setupFrameOrder(list: HTMLOListElement, host: FrameOrderHost): { readonly dragging: boolean } {
  let dragging = false;
  const line = document.createElement("div");
  line.className = "frame-drop";

  const rowOf = (id: string): HTMLElement | null => list.querySelector<HTMLElement>(`li[data-frame="${CSS.escape(id)}"]`);

  /** The rows of frame `id` and of the frames inside it. */
  const blockOf = (entries: readonly FrameEntry[], id: string): HTMLElement[] => {
    const start = entries.findIndex((entry) => entry.id === id);
    const end = entries.findIndex((entry, index) => index > start && entry.depth <= entries[start].depth);
    return entries.slice(start, end < 0 ? undefined : end).flatMap((entry) => rowOf(entry.id) ?? []);
  };

  const startDrag = (handle: HTMLElement, id: string, press: PointerEvent): void => {
    const entries = host.entries();
    const siblings = siblingsOf(entries, id);
    if (siblings.length === 0) return;
    dragging = true;
    const ended = new AbortController();
    const { signal } = ended;
    const block = blockOf(entries, id);
    let pointerY = press.clientY;
    let moved = false;
    let before: string | undefined = id;
    let scrolling = 0;

    /** Finds the gap between siblings nearest to the pointer and draws the line there. */
    const aim = (): void => {
      const listTop = list.getBoundingClientRect().top - list.scrollTop;
      const gaps = siblings.map((sibling) => ({ before: sibling as string | undefined, y: rowOf(sibling)!.getBoundingClientRect().top }));
      gaps.push({ before: undefined, y: blockOf(entries, siblings.at(-1)!).at(-1)!.getBoundingClientRect().bottom });
      const nearest = gaps.reduce((best, gap) => (Math.abs(gap.y - pointerY) < Math.abs(best.y - pointerY) ? gap : best));
      before = nearest.before;
      line.style.top = `${Math.max(0, nearest.y - listTop - 1)}px`;
      if (!line.isConnected) list.append(line);
    };

    const scrollAtEdge = (): void => {
      const { top, bottom } = list.getBoundingClientRect();
      const up = pointerY < top + SCROLL_EDGE && pointerY < press.clientY;
      const down = pointerY > bottom - SCROLL_EDGE && pointerY > press.clientY;
      const step = up ? -SCROLL_STEP : down ? SCROLL_STEP : 0;
      if (moved && step !== 0) {
        list.scrollTop += step;
        aim();
      }
      scrolling = requestAnimationFrame(scrollAtEdge);
    };

    const end = (drop: boolean): void => {
      if (signal.aborted) return;
      ended.abort();
      cancelAnimationFrame(scrolling);
      line.remove();
      for (const row of block) row.classList.remove("dragged");
      dragging = false;
      const shown = list.offsetParent !== null;
      if (drop && moved && shown && host.allowed()) host.move(id, before);
      host.done();
    };

    handle.setPointerCapture(press.pointerId);
    handle.addEventListener("pointermove", (e) => {
      if (e.pointerId !== press.pointerId) return;
      pointerY = e.clientY;
      if (!moved && Math.abs(pointerY - press.clientY) < 4) return;
      if (!moved) for (const row of block) row.classList.add("dragged");
      moved = true;
      aim();
    }, { signal });
    handle.addEventListener("pointerup", (e) => e.pointerId === press.pointerId && end(true), { signal });
    handle.addEventListener("pointercancel", (e) => e.pointerId === press.pointerId && end(false), { signal });
    handle.addEventListener("lostpointercapture", (e) => e.pointerId === press.pointerId && end(false), { signal });
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      end(false);
    }, { signal, capture: true });
    scrolling = requestAnimationFrame(scrollAtEdge);
  };

  list.addEventListener("pointerdown", (e) => {
    const handle = (e.target as Element).closest<HTMLElement>(".frame-handle");
    const id = handle?.closest<HTMLElement>("li")?.dataset.frame;
    if (!handle || !id || e.button !== 0 || dragging || !host.allowed()) return;
    e.preventDefault();
    startDrag(handle, id, e);
  });

  list.addEventListener("keydown", (e) => {
    const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    const id = (e.target as Element).closest<HTMLElement>("button[data-id]")?.dataset.id;
    if (!step || !id || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (dragging || !host.allowed()) return;
    const siblings = siblingsOf(host.entries(), id);
    const place = siblings.indexOf(id);
    if (siblings[place + step] === undefined) return;
    host.move(id, step < 0 ? siblings[place - 1] : siblings[place + 2]);
  });

  return {
    get dragging() {
      return dragging;
    },
  };
}
