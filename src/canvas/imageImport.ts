import type { EncodedImage, IconDrawing } from "../board/images";
import { newId, type IconItem, type ImageItem, type Point } from "../board/model";
import { IMAGE_TYPES, MAX_IMAGE_BYTES } from "../board/sanitize";
import { SVG_TYPE } from "../board/svgIcon";
import { t, tn } from "../i18n";

/** Longest side, in board px, of a newly added image. Smaller images keep their size, SVGs always get this one. */
export const MAX_IMAGE_SIZE = 480;

/** What deciding about a file needs: its name, MIME type and size. */
export type ImageFile = Pick<File, "name" | "type" | "size">;

/** The settled result of preparing (`importImage`) one accepted file: `undefined` when it is still too large afterwards. */
export type ReencodeResult = PromiseSettledResult<EncodedImage | IconDrawing | undefined>;

/**
 * The largest file worth trying: every image is shrunk and re-encoded before it is stored, so a phone photo of many
 * megabytes ends up far below `MAX_IMAGE_BYTES`. Above this, decoding costs more memory than a phone has to spare.
 */
export const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

const megabytes = (bytes: number): number => bytes / 1024 / 1024;

/** Whether `file` is a HEIC/HEIF photo (the default of many phone cameras), which most browsers can't decode. */
export const isHeic = (file: ImageFile): boolean =>
  /^image\/hei[cf]/.test(file.type) || /\.hei[cf]$/i.test(file.name);

const isSupported = (file: ImageFile): boolean => IMAGE_TYPES.has(file.type) || file.type === SVG_TYPE;

const fileNames = (files: ImageFile[]): string => files.map((file) => file.name || t("The pasted image")).join(", ");

/** The files worth re-encoding, and a notice for each kind of file left out: HEIC photos, other formats, too large to try. */
export function classifyImageFiles<F extends ImageFile>(files: F[]): { accepted: F[]; notices: string[] } {
  const notices: string[] = [];
  const heic = files.filter(isHeic);
  if (heic.length > 0) {
    notices.push(
      t("{files}: HEIC photos can't be added. Save photos as JPEG instead (in the camera settings, turn off high-efficiency or HEIF pictures).", { files: fileNames(heic) }),
    );
  }
  const unsupported = files.filter((file) => !isSupported(file) && !isHeic(file));
  if (unsupported.length > 0) {
    notices.push(t("{files}: only PNG, JPEG, GIF, WebP, AVIF and SVG images can be added.", { files: fileNames(unsupported) }));
  }
  const supported = files.filter(isSupported);
  const tooLarge = supported.filter((file) => file.size > MAX_IMPORT_BYTES);
  if (tooLarge.length > 0) {
    notices.push(
      tn(tooLarge.length, "{files} is larger than {megabytes} MB and was not added.", "{files} are larger than {megabytes} MB and were not added.", {
        files: fileNames(tooLarge),
        megabytes: megabytes(MAX_IMPORT_BYTES),
      }),
    );
  }
  return { accepted: supported.filter((file) => file.size <= MAX_IMPORT_BYTES), notices };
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
    notices.push(t("{files} could not be read as an image and was not added.", { files: fileNames(unreadable) }));
  }
  if (stillTooLarge.length > 0) {
    notices.push(
      t("{files} is still larger than {megabytes} MB after compression and was not added.", { files: fileNames(stillTooLarge), megabytes: megabytes(MAX_IMAGE_BYTES) }),
    );
  }
  return notices;
}

/**
 * Items for the prepared files, centred on `at`: icons exactly `MAX_IMAGE_SIZE` on their longer side, images at
 * most. The item of the n-th file is shifted by n × `step`, so several don't cover each other.
 */
export function placeImages(results: ReencodeResult[], at: Point, step: number): (ImageItem | IconItem)[] {
  return results.flatMap((result, index): (ImageItem | IconItem)[] => {
    if (result.status !== "fulfilled" || !result.value) return [];
    const { value } = result;
    const isIcon = "path" in value;
    const [width, height] = isIcon ? [value.vw, value.vh] : [value.width, value.height];
    const longest = Math.max(width, height);
    const scale = isIcon ? MAX_IMAGE_SIZE / longest : Math.min(1, MAX_IMAGE_SIZE / longest);
    const w = width * scale;
    const h = height * scale;
    const offset = index * step;
    const box = { x: at.x - w / 2 + offset, y: at.y - h / 2 + offset, w, h };
    return [isIcon ? { id: newId(), kind: "icon", ...value, ...box } : { id: newId(), kind: "image", src: value.src, ...box }];
  });
}
