/** Bytes per `String.fromCharCode` call: large enough to be fast, small enough for the engine's argument limit. */
const CHUNK = 0x8000;

/** Base64 of `bytes`, built chunk by chunk so a large board does not need one string per byte. */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
