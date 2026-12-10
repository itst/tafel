import type { EncodedImage } from "./images";
import { newId, type ImageItem, type Point } from "./model";
import { IMAGE_TYPES, MAX_IMAGE_BYTES } from "./sanitize";

/** Longest side, in board px, of a newly added image. */
export const MAX_IMAGE_SIZE = 480;

/** What deciding about a file needs: its name, MIME type and size. */
export type ImageFile = Pick<File, "name" | "type" | "size">;

/** The settled result of re-encoding one accepted file: `undefined` when it is still too large afterwards. */
export type ReencodeResult = PromiseSettledResult<EncodedImage | undefined>;

const MAX_MEGABYTES = MAX_IMAGE_BYTES / 1024 / 1024;

/** Whether `file` is a HEIC/HEIF photo (the default of many phone cameras), which most browsers can't decode. */
export const isHeic = (file: ImageFile): boolean =>
  /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);

const fileNames = (files: ImageFile[]): string => files.map((file) => file.name || "The pasted image").join(", ");

/** The files worth re-encoding, and a notice for each kind of file left out: HEIC photos, other formats, too large. */
export function classifyImageFiles<F extends ImageFile>(files: F[]): { accepted: F[]; notices: string[] } {
  const notices: string[] = [];
  const heic = files.filter(isHeic);
  if (heic.length > 0) {
    notices.push(
      `${fileNames(heic)}: HEIC photos can't be added. Save photos as JPEG instead (in the camera settings, turn off high-efficiency or HEIF pictures).`,
    );
  }
  const unsupported = files.filter((file) => !IMAGE_TYPES.has(file.type) && !isHeic(file));
  if (unsupported.length > 0) {
    notices.push(`${fileNames(unsupported)}: only PNG, JPEG, GIF, WebP and AVIF images can be added.`);
  }
  const supported = files.filter((file) => IMAGE_TYPES.has(file.type));
  const tooLarge = supported.filter((file) => file.size > MAX_IMAGE_BYTES);
  if (tooLarge.length > 0) {
    const one = tooLarge.length === 1;
    notices.push(
      `${fileNames(tooLarge)} ${one ? "is" : "are"} larger than ${MAX_MEGABYTES} MB and ${one ? "was" : "were"} not added.`,
    );
  }
  return { accepted: supported.filter((file) => file.size <= MAX_IMAGE_BYTES), notices };
}

/** A notice for accepted files that could not be decoded, and one for those still too large after re-encoding. */
export function reencodeNotices(accepted: ImageFile[], results: ReencodeResult[]): string[] {
  const unreadable = accepted.filter((_, index) => results[index].status === "rejected");
  const stillTooLarge = accepted.filter((_, index) => {
    const result = results[index];
    return result.status === "fulfilled" && result.value === undefined;
  });
  const notices: string[] = [];
  if (unreadable.length > 0) {
    notices.push(`${fileNames(unreadable)} could not be read as an image and was not added.`);
  }
  if (stillTooLarge.length > 0) {
    notices.push(
      `${fileNames(stillTooLarge)} is still larger than ${MAX_MEGABYTES} MB after compression and was not added.`,
    );
  }
  return notices;
}

/**
 * Image items for the re-encoded images, centred on `at` and scaled down to `MAX_IMAGE_SIZE`; the image of the n-th
 * file is shifted by n × `step`, so several images don't cover each other.
 */
export function placeImages(results: ReencodeResult[], at: Point, step: number): ImageItem[] {
  return results.flatMap((result, index): ImageItem[] => {
    if (result.status !== "fulfilled" || !result.value) return [];
    const { src, width, height } = result.value;
    const scale = Math.min(1, MAX_IMAGE_SIZE / Math.max(width, height));
    const w = width * scale;
    const h = height * scale;
    const offset = index * step;
    return [{ id: newId(), kind: "image", src, x: at.x - w / 2 + offset, y: at.y - h / 2 + offset, w, h }];
  });
}
