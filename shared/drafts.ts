import { isPlainObject, type Item } from "./boardItems.ts";
import { BOARD_ID } from "./protocol.ts";

/**
 * Boards an AI assistant prepared: the relay keeps them encrypted for a while under a key that is only in their link.
 * Web Crypto only, so that page and relay share it. A page can open drafts only in a secure context.
 */

/** Where a draft is and what opens it: `key` is 32 random bytes as base64url. */
export type DraftRef = { id: string; key: string };
/** A board file with a number that each change counts up, so a page can tell whether its copy is older. */
export type Draft = { format: "tafel"; version: 1; name: string; items: Item[]; revision: number };

const KEY_BYTES = 32;
const IV_BYTES = 12;
const LINK = /#draft=([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/;

const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64Url = (text: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

export const newDraftRef = (): DraftRef => ({ id: crypto.randomUUID(), key: toBase64Url(crypto.getRandomValues(new Uint8Array(KEY_BYTES))) });

export const draftHash = ({ id, key }: DraftRef): string => `#draft=${id}.${key}`;

/** Reads a whole link or only its hash; undefined unless both parts are well-formed. */
export function parseDraftLink(link: string): DraftRef | undefined {
  const match = LINK.exec(link.trim());
  return match && BOARD_ID.test(match[1]) ? { id: match[1], key: match[2] } : undefined;
}

const importKey = (key: string): Promise<CryptoKey> => crypto.subtle.importKey("raw", fromBase64Url(key), "AES-GCM", false, ["encrypt", "decrypt"]);

/** `draft` as `iv || AES-256-GCM ciphertext`. */
export async function sealDraft(draft: Draft, key: string): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const content = new TextEncoder().encode(JSON.stringify(draft));
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await importKey(key), content));
  const sealed = new Uint8Array(IV_BYTES + encrypted.length);
  sealed.set(iv);
  sealed.set(encrypted, IV_BYTES);
  return sealed;
}

const isDraft = (value: unknown): value is Draft =>
  isPlainObject(value) && value.format === "tafel" && typeof value.name === "string" && Array.isArray(value.items) && Number.isInteger(value.revision);

/** The draft in `sealed`; undefined for a wrong key or damaged data. Its items are not checked. */
export async function openDraft(sealed: Uint8Array<ArrayBuffer>, key: string): Promise<Draft | undefined> {
  try {
    const iv = sealed.subarray(0, IV_BYTES);
    const content = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await importKey(key), sealed.subarray(IV_BYTES));
    const draft: unknown = JSON.parse(new TextDecoder().decode(content));
    return isDraft(draft) ? draft : undefined;
  } catch {
    return undefined;
  }
}
