/**
 * Small settings in `localStorage` (default) or `sessionStorage`. Browsers may block or fill storage, which makes
 * every access throw; then reads find nothing and writes are dropped, so a setting is just not remembered.
 */
export type StorageKind = "local" | "session";

const storageOf = (kind: StorageKind): Storage => (kind === "local" ? localStorage : sessionStorage);

/** The stored value, or undefined when there is none or storage is unavailable. */
export function read(key: string, kind: StorageKind = "local"): string | undefined {
  try {
    return storageOf(kind).getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

/** Stores `value`; `undefined` removes the key. */
export function write(key: string, value: string | undefined, kind: StorageKind = "local"): void {
  try {
    if (value === undefined) storageOf(kind).removeItem(key);
    else storageOf(kind).setItem(key, value);
  } catch {
    return;
  }
}

/** Every key that starts with `prefix`; none when storage is unavailable. */
export function keysWith(prefix: string, kind: StorageKind = "local"): string[] {
  try {
    const storage = storageOf(kind);
    return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key) => key !== null && key.startsWith(prefix)) as string[];
  } catch {
    return [];
  }
}

/** Removes every key that starts with `prefix`. */
export function removeAll(prefix: string, kind: StorageKind = "local"): void {
  for (const key of keysWith(prefix, kind)) write(key, undefined, kind);
}
