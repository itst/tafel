import { convertConceptboard, isConceptboardExport, type PendingImage, sniffImageType } from "./conceptboard";
import { dataUrlToBlob, reencodeImage } from "./images";
import { boundsOf, type Box, FRAME_TITLE_HEIGHT, isBoxItem, type ImageItem, type Item } from "./model";
import { buildPdf, deflate, pdfPageSize, rgbOf } from "./pdf";
import type { Renderer } from "./render";
import { MAX_BOARD_BYTES, MAX_BOARD_ITEMS } from "../shared/protocol";
import { boardName, isValidItem, withinBoardLimits } from "./sanitize";

const EXPORT_PADDING = 40;
const RASTER_SCALE = 2;
const MAX_RASTER_SIDE = 16384;
const MAX_RASTER_PIXELS = 16_777_216;
/** Raster exports whose shorter side would come out smaller than this (px) fail instead of producing a sliver. */
export const MIN_RASTER_SIDE = 64;

type BoardFile = { format: "tafel"; version: 1; name: string; items: Item[] };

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
  if (board.format !== "tafel" || !Array.isArray(board.items)) throw new Error(`${source} is not a Tafel board file`);
  const valid = board.items.filter(isValidItem);
  const cleaned = await Promise.all(valid.map((item) => (item.kind === "image" ? cleanImage(item) : item)));
  return finishImport(cleaned, board.name, source, board.items.length);
}

/** Keeps the valid items and checks the board limits; throws if the board is too large. */
function finishImport(cleaned: (Item | undefined)[], name: unknown, source: string, total: number): ImportedBoard {
  const items = cleaned.filter((item): item is Item => item !== undefined && isValidItem(item));
  if (withinBoardLimits(items) !== items) {
    throw new Error(
      `${source} is too large to import: boards can hold at most ${MAX_BOARD_ITEMS} items and ${MAX_BOARD_BYTES / 1024 / 1024} MB.`,
    );
  }
  return { name: boardName(name, source), items, skipped: total - items.length };
}

/** Draws an SVG (built by `iconSvg`, sized by its own width and height) onto a canvas and returns it as PNG. */
async function rasterizeSvg(base64: string): Promise<Blob> {
  const url = URL.createObjectURL(dataUrlToBlob(`data:image/svg+xml;base64,${base64}`));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.naturalWidth, height: image.naturalHeight });
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("icon could not be drawn"))), "image/png"),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Decodes a Conceptboard image from its real bytes (whatever type it is labelled), or draws an icon, and
 * re-encodes it like an upload.
 */
async function conceptboardImage(image: PendingImage): Promise<string | undefined> {
  try {
    if (image.type === "image/svg+xml") return (await reencodeImage(await rasterizeSvg(image.data)))?.src;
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

/** Reads a `.tafel.json` file or a Conceptboard board download; see `readBoard` and `readConceptboard`. */
export async function importJson(file: File): Promise<ImportedBoard> {
  const data: unknown = JSON.parse(await file.text());
  return isConceptboardExport(data) ? readConceptboard(data, file.name) : readBoard(data, file.name);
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
 * `foreignObject` (the item labels), so they could not be read back.
 */
async function rasterize(renderer: Renderer, bounds: Box): Promise<HTMLCanvasElement> {
  const scale = rasterScale(bounds.w, bounds.h);
  const width = Math.max(1, Math.floor(bounds.w * scale));
  const height = Math.max(1, Math.floor(bounds.h * scale));
  if (Math.min(width, height) < MIN_RASTER_SIDE) throw new Error(`The board is too long and thin to export as an image (${width} × ${height} px).`);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderer.exportSvg(bounds))}`;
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
  const canvas = await rasterize(renderer, bounds);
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
  const canvas = await rasterize(renderer, bounds);
  const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  const data = await deflate(rgbOf(pixels));
  const pdf = buildPdf(name, pdfPageSize(bounds.w, bounds.h), { width: canvas.width, height: canvas.height, data });
  download(`${fileBaseName(name)}.pdf`, new Blob([pdf as Uint8Array<ArrayBuffer>], { type: "application/pdf" }));
  return true;
}
