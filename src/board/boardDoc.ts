import * as Y from "yjs";
import { isBoxItem, newId, type Box, type BoxItem, type ImageItem, type Item } from "./model";
import { boxOf, sameBox } from "./ops";
import { boardName, hasValidBox, isPlainObject, isValidItem, withinBoardLimits } from "./sanitize";
import { t } from "../i18n";

export const LOCAL_ORIGIN = Symbol("local");
const MERGE_ORIGIN = Symbol("merge");
const SETTLE_ORIGIN = Symbol("settle");

type StoredImage = Omit<ImageItem, "src"> & { asset: string };
type StoredItem = Exclude<Item, ImageItem> | StoredImage;

const BOX_FIELDS: ReadonlySet<string> = new Set(["x", "y", "w", "h"]);

/** Whether two versions of an item differ in more than their box. Item fields are plain values, except `runs`, which is replaced and never mutated, so identity tells. */
function contentDiffers(a: BoxItem, b: BoxItem): boolean {
  const [before, after] = [a, b] as unknown as Record<string, unknown>[];
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].some((key) => !BOX_FIELDS.has(key) && before[key] !== after[key]);
}

/**
 * Board content as a Yjs document, exposed as an immutable, z-ordered `Item[]`.
 * Image data lives once in the `assets` map so moving an image does not resend its pixels. Removing the last image
 * that uses an asset removes the asset in the same transaction, so undo brings both back. A new image writes the data
 * of its asset again, so it keeps it when someone else removes the asset at the same time.
 *
 * A moved item's box lives in the `geometry` map, so a move sends neither the item's text nor its drawing and does
 * not overwrite what others change in it. An entry there wins over the box in `items`, which then stays as it was
 * before the first move: undoing that move removes the entry, and the item must be back where it started.
 */
export class BoardDoc {
  readonly doc: Y.Doc;
  readonly undoManager: Y.UndoManager;
  private readonly itemMap: Y.Map<StoredItem>;
  private readonly geometry: Y.Map<Box>;
  private readonly order: Y.Array<string>;
  private readonly assets: Y.Map<string>;
  private readonly meta: Y.Map<string>;
  private readonly assetIds = new Map<string, string>();
  /** The data of every asset this board has held since it was opened, by asset id, also of those removed since. */
  private readonly heldAssets = new Map<string, string>();
  /** Items that are not stored as they are, by what they were put together from. */
  private readonly resolved = new WeakMap<StoredItem, { box: Box | undefined; item: Item }>();
  private cache: Item[] = [];
  private dirty = true;
  private beyond = 0;

  /** Without `createGeometry` a board writes like the release before this one, which only updated existing entries. */
  constructor(
    update?: Uint8Array,
    private readonly createGeometry = true,
  ) {
    this.doc = new Y.Doc();
    if (update) Y.applyUpdate(this.doc, update);
    this.itemMap = this.doc.getMap("items");
    this.geometry = this.doc.getMap("geometry");
    this.order = this.doc.getArray("order");
    this.assets = this.doc.getMap("assets");
    this.meta = this.doc.getMap("meta");
    this.undoManager = new Y.UndoManager([this.itemMap, this.geometry, this.order, this.assets], {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: Infinity,
    });
    for (const [id, src] of this.assets) this.holdAsset(id, src);
    this.assets.observe((event) => {
      for (const [id, change] of event.changes.keys) {
        const src = this.assets.get(id);
        if (src) this.holdAsset(id, src);
        else if (change.action === "delete" && this.assetIds.get(change.oldValue) === id) this.assetIds.delete(change.oldValue);
      }
    });
    this.doc.on("update", () => {
      this.dirty = true;
    });
  }

  static fromItems(name: string, items: Item[]): BoardDoc {
    const board = new BoardDoc();
    board.rename(name);
    board.apply(items);
    board.undoManager.clear();
    return board;
  }

  get items(): Item[] {
    if (this.dirty) {
      this.cache = this.read();
      this.dirty = false;
    }
    return this.cache;
  }

  /**
   * How many valid items the board holds beyond its limits: two people can each fill it and then merge. They stay in
   * the document, are left out of `items`, and come back once others are removed.
   */
  get overLimit(): number {
    void this.items;
    return this.beyond;
  }

  get name(): string {
    return boardName(this.meta.get("name"), t("Untitled board"));
  }

  rename(name: string): void {
    this.doc.transact(() => this.meta.set("name", name), LOCAL_ORIGIN);
  }

  /** The whole board, or with a `vector` (see there) only what changed since. */
  encode(vector?: Uint8Array): Uint8Array<ArrayBuffer> {
    return Y.encodeStateAsUpdate(this.doc, vector) as Uint8Array<ArrayBuffer>;
  }

  /** Says which changes the board holds now, for `encode`. */
  get vector(): Uint8Array {
    return Y.encodeStateVector(this.doc);
  }

  /** Writes the difference between the current items and `next` as one transaction. Invalid items are a bug and throw. */
  apply(next: Item[]): void {
    const previous = this.items;
    if (next === previous) return;
    const invalid = next.find((item) => !isValidItem(item));
    if (invalid) throw new Error(`Refusing to write an invalid ${String((invalid as { kind?: unknown }).kind)} item`);
    const previousById = new Map(previous.map((item) => [item.id, item]));
    const nextIds = new Set(next.map((item) => item.id));
    this.doc.transact(() => {
      for (const item of next) {
        const before = previousById.get(item.id);
        if (before !== item) this.write(item, before);
      }
      for (const item of previous) {
        if (nextIds.has(item.id)) continue;
        this.itemMap.delete(item.id);
        if (this.geometry.has(item.id)) this.geometry.delete(item.id);
      }
      this.syncOrder(previous, next, nextIds);
      if (previous.some((item) => item.kind === "image" && !nextIds.has(item.id))) this.removeUnusedAssets();
    }, LOCAL_ORIGIN);
  }

  /** Merges in a state saved or edited elsewhere (another tab, IndexedDB); merged changes are not undoable here. */
  merge(state: Uint8Array): void {
    Y.applyUpdate(this.doc, state, MERGE_ORIGIN);
  }

  /** Undoes this person's last step, and stores the data of images it brought back if someone else removed that since. */
  undo(): void {
    this.undoManager.undo();
    this.settleAssets();
  }

  /** Redoes the step undone last, with image data settled as in `undo`. */
  redo(): void {
    this.undoManager.redo();
    this.settleAssets();
  }

  /**
   * Takes back what was done here since there were `steps` undo steps, and leaves no step to redo it. The steps before
   * are out of reach meanwhile: Yjs's undo goes on to the next one when a step has nothing left to undo, as when
   * someone else changed the same items since.
   */
  undoSince(steps: number): void {
    const { undoManager } = this;
    const before = undoManager.undoStack.splice(0, steps);
    undoManager.stopCapturing();
    undoManager.undo();
    undoManager.undoStack.unshift(...before);
    undoManager.clear(false, true);
  }

  destroy(): void {
    this.undoManager.destroy();
    this.doc.destroy();
  }

  /** Stores a new or changed item, of which `before` is the current version. */
  private write(item: Item, before: Item | undefined): void {
    const { id } = item;
    if (!before || !isBoxItem(before) || !isBoxItem(item)) {
      if (this.geometry.has(id)) this.geometry.delete(id);
      this.itemMap.set(id, this.toStored(item, !before));
      return;
    }
    const moved = !sameBox(before, item);
    if (!this.boxEntry(id) && !(this.createGeometry && moved)) {
      this.itemMap.set(id, this.toStored(item));
      return;
    }
    if (moved) this.geometry.set(id, boxOf(item));
    if (contentDiffers(before, item)) {
      this.itemMap.set(id, this.toStored({ ...item, ...boxOf(this.itemMap.get(id) as BoxItem) }));
    }
    this.resolved.set(this.itemMap.get(id)!, { box: this.boxEntry(id), item });
  }

  /** The item's entry in `geometry`, unless it has none or a peer wrote something that is no box. */
  private boxEntry(id: string): Box | undefined {
    const entry: unknown = this.geometry.get(id);
    return isPlainObject(entry) && hasValidBox(entry) ? (entry as Box) : undefined;
  }

  private syncOrder(previous: Item[], next: Item[], nextIds: ReadonlySet<string>): void {
    const nextOrder = next.map((item) => item.id);
    const kept = previous.map((item) => item.id).filter((id) => nextIds.has(id));
    if (!kept.every((id, index) => nextOrder[index] === id)) {
      this.order.delete(0, this.order.length);
      this.order.insert(0, nextOrder);
      return;
    }
    const seen = new Set<string>();
    const stale: number[] = [];
    this.order.toArray().forEach((id, index) => {
      if (nextIds.has(id) && !seen.has(id)) seen.add(id);
      else stale.push(index);
    });
    for (const index of stale.reverse()) this.order.delete(index, 1);
    const added = nextOrder.slice(kept.length);
    if (added.length > 0) this.order.push(added);
  }

  private holdAsset(id: string, src: string): void {
    this.assetIds.set(src, id);
    this.heldAssets.set(id, src);
  }

  /**
   * Gives every stored image its data and removes data no image uses. Undo and redo reverse only this person's steps,
   * so they can part an image from data someone else removed. This is no step itself, so undo and redo go on as before.
   */
  private settleAssets(): void {
    this.doc.transact(() => {
      for (const stored of this.itemMap.values()) {
        if (!isPlainObject(stored) || stored.kind !== "image" || this.assets.has(stored.asset)) continue;
        const src = this.heldAssets.get(stored.asset);
        if (src) this.assets.set(stored.asset, src);
      }
      this.removeUnusedAssets();
    }, SETTLE_ORIGIN);
  }

  /** Deletes image data no stored item refers to, including items `items` leaves out (invalid or over the limits). */
  private removeUnusedAssets(): void {
    const used = new Set<string>();
    for (const stored of this.itemMap.values()) if (isPlainObject(stored) && stored.kind === "image") used.add(stored.asset);
    for (const id of [...this.assets.keys()]) if (!used.has(id)) this.assets.delete(id);
  }

  /**
   * The valid items in z-order. Simultaneous edits can leave an item out of `order`; those come last, sorted by id,
   * because the map's own order differs from one browser to the next.
   */
  private read(): Item[] {
    const result: Item[] = [];
    const seen = new Set<string>();
    const include = (id: string): void => {
      const stored = this.itemMap.get(id);
      if (!stored || seen.has(id)) return;
      seen.add(id);
      const item = this.fromStored(id, stored);
      if (isValidItem(item) && item.id === id) result.push(item);
    };
    for (const id of this.order.toArray()) include(id);
    const unordered = [...this.itemMap.keys()].filter((id) => !seen.has(id));
    for (const id of unordered.sort()) include(id);
    const shown = withinBoardLimits(result);
    this.beyond = result.length - shown.length;
    return shown;
  }

  /**
   * A `fresh` image, one this board did not hold, writes its data again even when an asset has it: someone else may be
   * removing that asset right now with the last image they see using it, and only data written since survives that.
   */
  private toStored(item: Item, fresh = false): StoredItem {
    if (item.kind !== "image") return item;
    const { src, ...rest } = item;
    const known = this.assetIds.get(src);
    const asset = known ?? newId();
    if (!known || fresh) this.assets.set(asset, src);
    this.assetIds.set(src, asset);
    return { ...rest, asset };
  }

  private fromStored(id: string, stored: StoredItem): Item {
    const box = stored.kind === "connector" ? undefined : this.boxEntry(id);
    if (stored.kind !== "image" && (!box || !isPlainObject(stored))) return stored;
    const cached = this.resolved.get(stored);
    if (cached && cached.box === box) return cached.item;
    const placed = box ? { ...stored, ...boxOf(box) } : stored;
    if (placed.kind !== "image") {
      this.resolved.set(stored, { box, item: placed });
      return placed;
    }
    const { asset, ...rest } = placed;
    const src = this.assets.get(asset);
    const item: ImageItem = { ...rest, src: src ?? "" };
    if (src) this.resolved.set(stored, { box, item });
    return item;
  }
}
