import { isNumber, MAX_COORDINATE } from "../../shared/boardItems";
import type { Point } from "./model";
export {
  boardName,
  hasValidBox,
  isColor,
  isImageDataUrl,
  isItemId,
  isNumber,
  isPlainObject,
  isValidItem,
  itemSize,
  MAX_IMAGE_BYTES,
  withinBoardLimits,
} from "../../shared/boardItems";

const MAX_PEER_NAME = 40;
export const IMAGE_TYPES: ReadonlySet<string> = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"]);

export function peerName(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, MAX_PEER_NAME) : undefined;
}

export function point(value: unknown): Point | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { x, y } = value as Record<string, unknown>;
  return isNumber(x, -MAX_COORDINATE, MAX_COORDINATE) && isNumber(y, -MAX_COORDINATE, MAX_COORDINATE) ? { x, y } : undefined;
}
