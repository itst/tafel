import { embeddedFonts } from "../sharing/relayFonts";
import { convertConceptboard, isConceptboardExport, type PendingImage, sniffImageType } from "./conceptboard";
import { dataUrlToBlob, drawSvg, reencodeImage } from "./images";
import { boundsOf, type Box, FRAME_TITLE_HEIGHT, isBoxItem, type ImageItem, type Item } from "./model";
import { buildPdf, deflate, pdfPageSize, rgbOf } from "./pdf";
import type { Renderer } from "../canvas/render";
import { MAX_BOARD_BYTES, MAX_BOARD_ITEMS } from "../../shared/protocol";
import { BoardDoc } from "./boardDoc";
import type { BoardRecord } from "./db";
import { boardName, isValidItem, withinBoardLimits } from "./sanitize";
import { t } from "../i18n";

const EXPORT_PADDING = 40;
const RASTER_SCALE = 2;
const MAX_RASTER_SIDE = 16384;
const MAX_RASTER_PIXELS = 16_777_216;
/** Raster exports whose shorter side would come out smaller than this (px) fail instead of producing a sliver. */
export const MIN_RASTER_SIDE = 64;

type BoardFile = { format: "tafel"; version: 1; name: string; items: Item[] };
/** Several boards in one file, e.g. to take them to another address. */
type BoardsFile = { format: "tafel-boards"; version: 1; boards: BoardFile[] };

const fileBaseName = (name: string): string => name.replace(/[^\p{L}\p{N} _.-]/gu, "").trim() || "board";

function download(name: string, content: Blob): void {
  const url = URL.createObjectURL(content);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportJson(name: string, items: Item[]): void {
  const file: BoardFile = { format: "tafel", version: 1, name, items };
  download(`${fileBaseName(name)}.tafel.json`, new Blob([JSON.stringify(file)], { type: "application/json" }));
}

function storedBoardJson({ state }: BoardRecord): string {
  const board = new BoardDoc(state);
  try {
    const file: BoardFile = { format: "tafel", version: 1, name: board.name, items: board.items };
    return JSON.stringify(file);
  } finally {
    board.destroy();
  }
}

/** A file with all `records`, and how many had to be left out because they could not be read. */
export function boardsFile(records: BoardRecord[]): { content: Blob; failed: number } {
  const boards = records.flatMap((record) => {
    try {
      return [storedBoardJson(record)];
    } catch (error) {
      console.error(`Tafel: board ${record.id} could not be exported`, error);
      return [];
    }
  });
  const parts = boards.flatMap((board, index) => (index === 0 ? [board] : [",", board]));
  const content = new Blob(['{"format":"tafel-boards","version":1,"boards":[', ...parts, "]}"], { type: "application/json" });
  return { content, failed: records.length - boards.length };
}

/** Downloads all `records` as one file; returns how many could not be read. */
export function exportBoards(records: BoardRecord[]): number {
  const { content, failed } = boardsFile(records);
  if (failed < records.length) download("Tafel.tafel.json", content);
  return failed;
}

export type ImportedBoard = { name: string; items: Item[]; skipped: number };

/** Re-encodes an image item's data like an upload; `undefined` if it cannot be decoded or stays over 4 MB. */
async function cleanImage(item: ImageItem): Promise<ImageItem | undefined> {
  try {
    const encoded = await reencodeImage(dataUrlToBlob(item.src));
    return encoded && { ...item, src: encoded.src };
  } catch (error) {
    console.warn(`Tafel: dropped imported image ${item.id}`, error);
    return undefined;
  }
}

/**
 * Validates parsed `.tafel.json` data from `source` (a file name, used in messages and as fallback name).
 * Invalid items are skipped and counted; images are re-encoded like uploads.
 * Throws if the data is not a Tafel board or exceeds the board limits.
 */
export async function readBoard(data: unknown, source: string): Promise<ImportedBoard> {
  const board = data as Partial<BoardFile>;
  if (board.format !== "tafel" || !Array.isArray(board.items)) throw new Error(t("{source} is not a Tafel board file", { source }));
  const valid = board.items.filter(isValidItem);
  const cleaned = await Promise.all(valid.map(async (item) => (item.kind === "image" ? cleanImage(item) : item)));
  return finishImport(cleaned, board.name, source, board.items.length);
}

/**
 * Keeps the valid items, of several with one id the first (a board holds an id once, so the others would vanish
 * without a word), and checks the board limits; throws if the board is too large.
 */
function finishImport(cleaned: (Item | undefined)[], name: unknown, source: string, total: number): ImportedBoard {
  const seen = new Set<string>();
  const items = cleaned.filter((item): item is Item => {
    if (item === undefined || !isValidItem(item) || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  if (withinBoardLimits(items) !== items) {
    throw new Error(
      t("{source} is too large to import: boards can hold at most {items} items and {megabytes} MB.", { source, items: MAX_BOARD_ITEMS, megabytes: MAX_BOARD_BYTES / 1024 / 1024 }),
    );
  }
  return { name: boardName(name, source), items, skipped: total - items.length };
}

/**
 * Decodes a Conceptboard image from its real bytes (whatever type it is labelled), or draws an icon, and
 * re-encodes it like an upload.
 */
async function conceptboardImage(image: PendingImage): Promise<string | undefined> {
  try {
    if (image.type === "image/svg+xml") return (await reencodeImage(await drawSvg(atob(image.data))))?.src;
    const type = sniffImageType(image.data, image.type);
    const encoded = await reencodeImage(dataUrlToBlob(`data:${type};base64,${image.data}`));
    return encoded?.src;
  } catch (error) {
    console.warn(`Tafel: dropped imported image ${image.id}`, error);
    return undefined;
  }
}

/** Imports a Conceptboard board download (see `convertConceptboard`); validated and limited like a Tafel import. */
export async function readConceptboard(data: unknown, source: string): Promise<ImportedBoard> {
  const board = convertConceptboard(data);
  const sources = new Map(
    await Promise.all(board.images.map(async (image) => [image.id, await conceptboardImage(image)] as const)),
  );
  const cleaned = board.items.map((item) => {
    if (item.kind !== "image") return item;
    const src = sources.get(item.id);
    return src ? { ...item, src } : undefined;
  });
  const ids = new Set(cleaned.flatMap((item) => (item ? [item.id] : [])));
  const linked = cleaned.map((item) => (item?.kind === "connector" && !(ids.has(item.from) && ids.has(item.to)) ? undefined : item));
  return finishImport(linked, board.name, source, board.total);
}

function isBoardsFile(data: unknown): data is BoardsFile {
  const file = data as Partial<BoardsFile> | null;
  return file?.format === "tafel-boards" && Array.isArray(file.boards);
}

/**
 * The boards in a `.tafel.json` file with one or all boards, or in a Conceptboard board download, each to be read on
 * its own, so one that cannot be imported does not stop the others; see `readBoard` and `readConceptboard`.
 */
export async function boardsIn(file: File): Promise<(() => Promise<ImportedBoard>)[]> {
  const text = await file.text();
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(t("{source} is not a Tafel board file", { source: file.name }));
  }
  if (isBoardsFile(data)) return data.boards.map((board) => () => readBoard(board ?? {}, file.name));
  return [() => (isConceptboardExport(data) ? readConceptboard(data, file.name) : readBoard(data, file.name))];
}

/** The board area an export shows: every box item plus padding, with room for a frame title at the top. */
function exportBounds(items: Item[]): Box | undefined {
  const bounds = boundsOf(items.filter(isBoxItem));
  return (
    bounds && {
      x: bounds.x - EXPORT_PADDING,
      y: bounds.y - EXPORT_PADDING - FRAME_TITLE_HEIGHT,
      w: bounds.w + EXPORT_PADDING * 2,
      h: bounds.h + EXPORT_PADDING * 2 + FRAME_TITLE_HEIGHT,
    }
  );
}

export function exportSvg(name: string, items: Item[], renderer: Renderer): void {
  const bounds = exportBounds(items);
  if (bounds) download(`${fileBaseName(name)}.svg`, new Blob([renderer.exportSvg(bounds)], { type: "image/svg+xml" }));
}

/**
 * Pixels per board pixel for a raster export of `width` × `height` board pixels: `RASTER_SCALE` (sharp on
 * high-density screens and in print) unless that would exceed the canvas limits browsers share (Safari's are lowest).
 */
export function rasterScale(width: number, height: number): number {
  return Math.min(
    RASTER_SCALE,
    MAX_RASTER_SIDE / width,
    MAX_RASTER_SIDE / height,
    Math.sqrt(MAX_RASTER_PIXELS / (width * height)),
  );
}

/**
 * Draws the board's SVG export into a canvas. Works offline and from `file://`: the SVG contains only inline styles
 * and data-URL images, and is loaded as a data URL, since Chrome taints canvases drawn from blob-URL SVGs with
 * `foreignObject` (the item labels), so they could not be read back. Fonts of the relay are put inside for the same
 * reason; an SVG download only names them, since it would pass the font files on.
 */
async function rasterize(renderer: Renderer, bounds: Box, items: Item[]): Promise<HTMLCanvasElement> {
  const scale = rasterScale(bounds.w, bounds.h);
  const width = Math.max(1, Math.floor(bounds.w * scale));
  const height = Math.max(1, Math.floor(bounds.h * scale));
  if (Math.min(width, height) < MIN_RASTER_SIDE) throw new Error(`The board is too long and thin to export as an image (${width} × ${height} px).`);
  const image = new Image();
  const snapshot = renderer.exportSnapshot(bounds);
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(snapshot(await embeddedFonts(items)))}`;
  await image.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot create a canvas this large.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return canvas;
}

const canvasBlob = (canvas: HTMLCanvasElement, type: string): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The image could not be encoded."))), type),
  );

/** Downloads the board as a PNG; resolves to `false` if the board is empty. */
export async function exportPng(name: string, items: Item[], renderer: Renderer): Promise<boolean> {
  const bounds = exportBounds(items);
  if (!bounds) return false;
  const canvas = await rasterize(renderer, bounds, items);
  download(`${fileBaseName(name)}.png`, await canvasBlob(canvas, "image/png"));
  return true;
}

/**
 * Downloads the board as a one-page PDF holding a lossless image of it, at the board's size (1 px = 0.75 pt, scaled
 * down to the largest page viewers accept). Built without libraries: the pixels are compressed with the browser's
 * `CompressionStream`. Resolves to `false` if the board is empty.
 */
export async function exportPdf(name: string, items: Item[], renderer: Renderer): Promise<boolean> {
  const bounds = exportBounds(items);
  if (!bounds) return false;
  const canvas = await rasterize(renderer, bounds, items);
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  const data = await deflate(rgbOf(pixels));
  const pdf = buildPdf(name, pdfPageSize(bounds.w, bounds.h), { width: canvas.width, height: canvas.height, data });
  download(`${fileBaseName(name)}.pdf`, new Blob([pdf as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
  return true;
}
