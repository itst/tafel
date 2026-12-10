import { MAX_IMAGE_BYTES } from "./sanitize";

const MAX_DIMENSION = 2048;
const JPEG_QUALITY = 0.9;
const LOSSY_TYPES: ReadonlySet<string> = new Set(["image/jpeg", "image/webp", "image/avif"]);

export type EncodedImage = { src: string; width: number; height: number };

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
 * Decodes an image file and draws it into a fresh canvas, which drops metadata such as EXIF/GPS and anything
 * hidden in the original file, and caps the size at 2048 px. The result is JPEG for opaque images from lossy
 * formats (JPEG, WebP, AVIF) and PNG otherwise; a PNG over 4 MB falls back to JPEG on white.
 * Returns `undefined` if the result would still exceed 4 MB.
 */
export async function reencodeImage(file: Blob): Promise<EncodedImage | undefined> {
  const bitmap = await createImageBitmap(file);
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
    const photo = LOSSY_TYPES.has(file.type) && isOpaque(canvas);
    const png = photo ? undefined : canvas.toDataURL("image/png");
    const src =
      png && dataUrlBytes(png) <= MAX_IMAGE_BYTES ? png : render("#ffffff").toDataURL("image/jpeg", JPEG_QUALITY);
    return dataUrlBytes(src) <= MAX_IMAGE_BYTES ? { src, width, height } : undefined;
  } finally {
    bitmap.close();
  }
}
