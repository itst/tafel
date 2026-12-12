import type { EncodedImage, IconDrawing } from "./images";
import { newId, type IconItem, type ImageItem, type Point } from "./model";
import { IMAGE_TYPES, MAX_IMAGE_BYTES } from "./sanitize";
import { SVG_TYPE } from "./svgIcon";

/** Longest side, in board px, of a newly added image. */
export const MAX_IMAGE_SIZE = 480;
/** Shortest an icon's longer side gets, in board px: many are drawn on a grid of only 16 or 24. */
export const MIN_ICON_SIZE = 96;

/** What deciding about a file needs: its name, MIME type and size. */
export type ImageFile = Pick<File, "name" | "type" | "size">;

/** The settled result of preparing (`importImage`) one accepted file: `undefined` when it is still too large afterwards. */
export type ReencodeResult = PromiseSettledResult<EncodedImage | IconDrawing | undefined>;

const MAX_MEGABYTES = MAX_IMAGE_BYTES / 1024 / 1024;

/** Whether `file` is a HEIC/HEIF photo (the default of many phone cameras), which most browsers can't decode. */
export const isHeic = (file: ImageFile): boolean =>
  /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);

const isSupported = (file: ImageFile): boolean => IMAGE_TYPES.has(file.type) || file.type === SVG_TYPE;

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
  const unsupported = files.filter((file) => !isSupported(file) && !isHeic(file));
  if (unsupported.length > 0) {
    notices.push(`${fileNames(unsupported)}: only PNG, JPEG, GIF, WebP, AVIF and SVG images can be added.`);
  }
  const supported = files.filter(isSupported);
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
 * Items for the prepared files, centred on `at` and scaled down to `MAX_IMAGE_SIZE`, icons also up to
 * `MIN_ICON_SIZE`; the item of the n-th file is shifted by n × `step`, so several don't cover each other.
 */
export function placeImages(results: ReencodeResult[], at: Point, step: number): (ImageItem | IconItem)[] {
  return results.flatMap((result, index): (ImageItem | IconItem)[] => {
    if (result.status !== "fulfilled" || !result.value) return [];
    const { value } = result;
    const isIcon = "path" in value;
    const [width, height] = isIcon ? [value.vw, value.vh] : [value.width, value.height];
    const longest = Math.max(width, height);
    const scale = Math.min(isIcon ? Math.max(1, MIN_ICON_SIZE / longest) : 1, MAX_IMAGE_SIZE / longest);
    const w = width * scale;
    const h = height * scale;
    const offset = index * step;
    const box = { x: at.x - w / 2 + offset, y: at.y - h / 2 + offset, w, h };
    return [isIcon ? { id: newId(), kind: "icon", ...value, ...box } : { id: newId(), kind: "image", src: value.src, ...box }];
  });
}
