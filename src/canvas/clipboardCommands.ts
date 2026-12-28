import { selectionText } from "../board/boardText";
import { clipboardContent, type ClipboardContent, itemsFromHtml, itemsFromJson } from "../board/clipboard";
import { isHeic } from "./imageImport";
import { isTypingTarget } from "./keys";
import {
  boundsOf,
  center,
  containsBox,
  createBoxItem,
  DEFAULT_SIZES,
  hasText,
  isBoxItem,
  type BoxItem,
  type FrameItem,
  type Item,
  type Point,
  type StickyItem,
} from "../board/model";
import { extractSubset } from "../board/ops";
import { pastedRuns } from "./pastedHtml";
import { contentOf, withContent } from "../board/runs";
import { splittable } from "../board/splitNote";
import type { VoteResult } from "../session/voting";
import type { Store } from "../board/store";
import { t, tn } from "../i18n";

/** What copying and pasting need from the controller. */
export type ClipboardHost = {
  /** The selected items that may be changed (cut removes only these). */
  editableSelection(): ReadonlySet<string>;
  deleteSelection(): void;
  /** Where a keyboard paste goes: the last pointer position on the board, else the middle of the view. */
  pastePoint(): Point;
  viewportCenter(): Point;
  /** Adds clones of `items` shifted by `dx`, `dy` and selects them. */
  insertCopies(items: Item[], dx: number, dy: number): void;
  insertImages(files: File[], at: Point): Promise<void>;
  /** Adds `items` and selects them; false if the board is full. */
  addAndSelect(items: Item[]): boolean;
  /** The results of the votes held on the board. */
  voteResults(): VoteResult[];
  notify(message: string): void;
};

/**
 * The files to add from a paste that also holds `text`: all of them if there is an image, or if there is no text but
 * their names (a file manager's copy), so those that cannot be added are reported. Otherwise none: the text counts.
 */
export function pastedFiles(files: Iterable<File>, text: string): File[] {
  const all = [...files];
  const names = new Set(all.map((file) => file.name));
  const onlyNames = text.split(/\r?\n/).every((line) => !line.trim() || names.has(line.trim()));
  return onlyNames || all.some((file) => file.type.startsWith("image/") || isHeic(file)) ? all : [];
}

/** A sticky note around `at` with pasted `text` and the formats `html` gives it; undefined if there is no text. */
export function pastedNote(text: string, html: string, at: Point): BoxItem | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  const { w, h } = DEFAULT_SIZES.sticky;
  const note = createBoxItem("sticky", { x: at.x - w / 2, y: at.y - h / 2, w, h }) as StickyItem;
  return withContent(note, contentOf(pastedRuns(trimmed, html) ?? [{ insert: trimmed }]));
}

/**
 * Copy, cut and paste of board items, by keyboard (the document's clipboard events) and by button (the async
 * Clipboard API). Items always travel inside `text/html` (`clipboardContent`), since Safari accepts only standard types.
 */
export class ClipboardCommands {
  constructor(
    private readonly store: Store,
    private readonly host: ClipboardHost,
  ) {
    document.addEventListener("copy", (e) => this.onCopy(e, false));
    document.addEventListener("cut", (e) => this.onCopy(e, true));
    document.addEventListener("paste", this.onPaste);
  }

  /** Copies the selection with the async Clipboard API, for touch screens without a copy shortcut. */
  async copySelection(): Promise<void> {
    const subset = extractSubset(this.store.items, this.copiedIds());
    if (subset.length === 0) return;
    const { html, text } = this.contentOf(subset);
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        }),
      ]);
      const count = subset.filter((item) => item.kind !== "connector").length || subset.length;
      this.host.notify(tn(count, "Copied 1 item.", "Copied {count} items."));
    } catch {
      this.host.notify(t("Copying failed: this browser did not allow access to the clipboard."));
    }
  }

  /** Pastes Tafel items, an image or text from the async Clipboard API into the middle of the view. */
  async pasteFromClipboard(): Promise<void> {
    const session = this.store.boardSession;
    let contents: ClipboardItems;
    try {
      contents = await navigator.clipboard.read();
    } catch {
      this.host.notify(t("Pasting failed: this browser did not allow access to the clipboard."));
      return;
    }
    if (session !== this.store.boardSession) return;
    const at = this.host.viewportCenter();
    for (const content of contents) {
      const html = content.types.includes("text/html") ? await (await content.getType("text/html")).text() : "";
      if (session !== this.store.boardSession) return;
      if (html) {
        const copied = itemsFromHtml(html);
        if (copied) {
          this.pasteItems(copied, at);
          return;
        }
      }
      const imageType = content.types.find((type) => type.startsWith("image/"));
      if (imageType) {
        const blob = await content.getType(imageType);
        if (session !== this.store.boardSession) return;
        await this.host.insertImages([new File([blob], "", { type: imageType })], at);
        return;
      }
      if (content.types.includes("text/plain")) {
        const text = await (await content.getType("text/plain")).text();
        if (session !== this.store.boardSession) return;
        if (this.pasteText(text, html, at)) return;
      }
    }
    this.host.notify(t("The clipboard holds nothing Tafel can paste."));
  }

  /** The selection with everything inside its frames, locked or not, but nothing that is hidden from this person. */
  private copiedIds(): Set<string> {
    const { items, selection, concealed, covered } = this.store;
    const frames = items.filter((item): item is FrameItem => item.kind === "frame" && selection.has(item.id));
    const inside = items.filter((item) => isBoxItem(item) && !concealed.has(item.id) && !covered.has(item.id) && frames.some((frame) => containsBox(frame, item)));
    return new Set([...selection, ...inside.map((item) => item.id)]);
  }

  private contentOf(subset: Item[]): ClipboardContent {
    if (subset.filter(hasText).length < 2) return clipboardContent(subset);
    return clipboardContent(subset, selectionText(this.store.items, new Set(subset.map((item) => item.id)), this.host.voteResults()));
  }

  private onCopy(e: ClipboardEvent, cut: boolean): void {
    if (isTypingTarget(document.activeElement) || !e.clipboardData) return;
    const ids = cut ? this.host.editableSelection() : this.copiedIds();
    const subset = extractSubset(this.store.items, ids);
    if (subset.length === 0) return;
    const { html, text } = this.contentOf(subset);
    e.clipboardData.setData("text/html", html);
    e.clipboardData.setData("text/plain", text);
    e.preventDefault();
    if (cut) this.host.deleteSelection();
  }

  private onPaste = (e: ClipboardEvent): void => {
    if (isTypingTarget(document.activeElement) || !e.clipboardData) return;
    e.preventDefault();
    const data = e.clipboardData;
    const at = this.host.pastePoint();
    const html = data.getData("text/html");
    const copied = itemsFromHtml(html);
    if (copied) {
      this.pasteItems(copied, at);
      return;
    }
    const text = data.getData("text/plain");
    const files = pastedFiles(data.files, text);
    if (files.length > 0) {
      void this.host.insertImages(files, at);
      return;
    }
    this.pasteText(text, html, at);
  };

  /** Inserts copied items (JSON from another Tafel board) centred on `at`, keeping only valid ones. */
  private pasteItems(json: string, at: Point): void {
    const items = itemsFromJson(json);
    const bounds = boundsOf(items.filter(isBoxItem));
    if (!bounds) return;
    const middle = center(bounds);
    this.host.insertCopies(items, at.x - middle.x, at.y - middle.y);
  }

  /** Adds `text` as a sticky note around `at`, with the formats `html` gives it; false if there is no text. */
  private pasteText(text: string, html: string, at: Point): boolean {
    const note = pastedNote(text, html, at);
    if (note && this.host.addAndSelect([note]) && splittable([note], new Set([note.id])))
      this.host.notify(t("Pasted as one note. “Split into notes” at the top makes one of every line."));
    return note !== undefined;
  }
}
