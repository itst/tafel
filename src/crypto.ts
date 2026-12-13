const PBKDF2_ITERATIONS = 600_000;

/** The password is the only secret protecting a shared board, so sharing refuses shorter ones. */
export const MIN_PASSWORD_LENGTH = 12;
const IV_LENGTH = 12;

/** Key material for a shared board. `verifier` proves knowledge of the password to the server; `key` never leaves the browser. */
export type BoardKeys = { key: CryptoKey; verifier: Uint8Array<ArrayBuffer> };

export async function deriveKeys(password: string, boardId: string): Promise<BoardKeys> {
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(`tafel:${boardId}`), iterations: PBKDF2_ITERATIONS },
      material,
      512,
    ),
  );
  const key = await crypto.subtle.importKey("raw", bits.slice(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]);
  return { key, verifier: bits.slice(32) };
}

export async function encrypt(key: CryptoKey, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data));
  const result = new Uint8Array(IV_LENGTH + cipher.length);
  result.set(iv);
  result.set(cipher, IV_LENGTH);
  return result;
}

export async function decrypt(key: CryptoKey, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: data.slice(0, IV_LENGTH) }, key, data.slice(IV_LENGTH));
  return new Uint8Array(plain);
}
