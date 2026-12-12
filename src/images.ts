import type { Box, IconItem } from "./model";
import { hasValidBox, MAX_IMAGE_BYTES } from "./sanitize";
import { iconPaths, type IconSource, readIcon, sizedSvg, SVG_TYPE } from "./svgIcon";

const MAX_DIMENSION = 2048;
/** Longest side, in px, SVG pictures are drawn at: above `MAX_IMAGE_SIZE`, so all of them are placed at that size. */
const SVG_PICTURE_SIZE = 1024;
const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
const JPEG_QUALITY = 0.9;
const LOSSY_TYPES: ReadonlySet<string> = new Set(["image/jpeg", "image/webp", "image/avif"]);

export type EncodedImage = { src: string; width: number; height: number };
/** An icon item without its place on the board. */
export type IconDrawing = Pick<IconItem, "path" | "evenOddPath" | "vx" | "vy" | "vw" | "vh" | "color">;

const dataUrlBytes = (dataUrl: string): number => Math.floor(((dataUrl.length - dataUrl.indexOf(",") - 1) * 3) / 4);

function isOpaque(canvas: HTMLCanvasElement): boolean {
  const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
  for (let alpha = 3; alpha < data.length; alpha += 4) {
    if (data[alpha] !== 255) return false;
  }
  return true;
}

/** Turns a base64 image data URL back into a Blob without `fetch`, which the CSP does not allow for data URLs. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const type = dataUrl.slice(dataUrl.indexOf(":") + 1, dataUrl.indexOf(";"));
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type });
}

/**
 * Decodes an image file, or takes a canvas (`drawSvg`), and draws it into a fresh canvas, which drops metadata such
 * as EXIF/GPS and anything hidden in the original file, and caps the size at 2048 px. The result is JPEG for opaque
 * images from lossy formats (JPEG, WebP, AVIF) and PNG otherwise; a PNG over 4 MB falls back to JPEG on white.
 * Returns `undefined` if the result would still exceed 4 MB.
 */
export async function reencodeImage(source: Blob | HTMLCanvasElement): Promise<EncodedImage | undefined> {
  const bitmap = await createImageBitmap(source);
  const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const render = (background?: string): HTMLCanvasElement => {
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const context = canvas.getContext("2d")!;
    if (background) {
      context.fillStyle = background;
      context.fillRect(0, 0, width, height);
    }
    context.drawImage(bitmap, 0, 0, width, height);
    return canvas;
  };
  try {
    const canvas = render();
    const photo = source instanceof Blob && LOSSY_TYPES.has(source.type) && isOpaque(canvas);
    const png = photo ? undefined : canvas.toDataURL("image/png");
    const src =
      png && dataUrlBytes(png) <= MAX_IMAGE_BYTES ? png : render("#ffffff").toDataURL("image/jpeg", JPEG_QUALITY);
    return dataUrlBytes(src) <= MAX_IMAGE_BYTES ? { src, width, height } : undefined;
  } finally {
    bitmap.close();
  }
}

/**
 * Draws an SVG onto a canvas, where its scripts do not run and nothing external is loaded, and returns that.
 * Its longer side becomes `side`, or by default its own size up to 2048 px.
 * It comes from a `data:` URL because Chrome taints canvases drawn from `blob:` SVGs that hold a `foreignObject`.
 */
export async function drawSvg(source: string, side?: number): Promise<HTMLCanvasElement> {
  const image = new Image();
  image.src = `data:${SVG_TYPE};charset=utf-8,${encodeURIComponent(source)}`;
  await image.decode();
  const { naturalWidth, naturalHeight } = image;
  if (naturalWidth === 0 || naturalHeight === 0) throw new Error("the SVG has no size");
  const longest = Math.max(naturalWidth, naturalHeight);
  const scale = (side ?? Math.min(longest, MAX_DIMENSION)) / longest;
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d")!.drawImage(image, 0, 0, width, height);
  return canvas;
}

/** The box around everything an icon draws, measured by the browser on paths built from its checked data. */
function drawnBox(icon: IconSource): Box {
  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  const group = document.createElementNS(SVG_NAMESPACE, "g");
  for (const d of [...iconPaths(icon.path), ...iconPaths(icon.evenOddPath)]) {
    const path = document.createElementNS(SVG_NAMESPACE, "path");
    path.setAttribute("d", d);
    group.append(path);
  }
  Object.assign(svg.style, { position: "fixed", visibility: "hidden", width: "0", height: "0" });
  svg.append(group);
  document.body.append(svg);
  try {
    const { x, y, width, height } = group.getBBox();
    return { x, y, w: width, h: height };
  } finally {
    svg.remove();
  }
}

/** `icon` without the margin around its `drawn` box; undefined if nothing would be seen or it is too large for a board. */
export function trimIcon({ viewBox, ...icon }: IconSource, drawn: Box): IconDrawing | undefined {
  const area = viewBox ?? drawn;
  const vx = Math.max(drawn.x, area.x);
  const vy = Math.max(drawn.y, area.y);
  const vw = Math.min(drawn.x + drawn.w, area.x + area.w) - vx;
  const vh = Math.min(drawn.y + drawn.h, area.y + area.h) - vy;
  return vw > 0 && vh > 0 && hasValidBox({ x: vx, y: vy, w: vw, h: vh }) ? { ...icon, vx, vy, vw, vh } : undefined;
}

/**
 * Prepares an image file for the board: an SVG in one color becomes an icon, any other SVG a picture of it, and
 * everything else is re-encoded (`reencodeImage`). The markup of an SVG never gets past this function.
 */
export async function importImage(file: Blob): Promise<EncodedImage | IconDrawing | undefined> {
  if (file.type !== SVG_TYPE) return reencodeImage(file);
  const source = await file.text();
  const icon = readIcon(source);
  return (icon && trimIcon(icon, drawnBox(icon))) ?? reencodeImage(await drawSvg(sizedSvg(source, SVG_PICTURE_SIZE) ?? source, SVG_PICTURE_SIZE));
}
