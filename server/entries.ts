import type { Entry } from "../shared/protocol.ts";

/** From this size on, a part is passed on as it is; copying smaller ones together costs less than handling each. */
const CHUNK_BYTES = 64 * 1024;

/**
 * A log entry as the relay holds it: `json` is the encoded `Entry`, the same bytes in the log file and in every
 * welcome, so nobody who joins needs a copy. `size` is the length of its data, which counts against the limits.
 */
export type StoredEntry = { seq: number; size: number; json: Buffer };

export const storedEntry = ({ seq, data }: Entry): StoredEntry => ({ seq, size: data.length, json: Buffer.from(JSON.stringify({ seq, data })) });

export const sizeOf = (entries: StoredEntry[]): number => entries.reduce((sum, entry) => sum + entry.size, 0);

/** The same bytes in fewer pieces: neighboring small parts are copied together, large ones stay the buffers they are. */
export function inChunks(parts: Iterable<Buffer>): Buffer[] {
  const chunks: Buffer[] = [];
  let small: Buffer[] = [];
  let smallBytes = 0;
  const flush = (): void => {
    if (small.length > 0) chunks.push(Buffer.concat(small, smallBytes));
    small = [];
    smallBytes = 0;
  };
  for (const part of parts) {
    if (part.length >= CHUNK_BYTES) {
      flush();
      chunks.push(part);
      continue;
    }
    small.push(part);
    smallBytes += part.length;
    if (smallBytes >= CHUNK_BYTES) flush();
  }
  flush();
  return chunks;
}

const NEWLINE = Buffer.from("\n");
const COMMA = Buffer.from(",");

/** The entries as lines of a log file. */
export const logLines = (entries: StoredEntry[]): Buffer[] => inChunks(entries.flatMap(({ json }) => [json, NEWLINE]));

/** The `welcome` message in pieces, to be sent as the fragments of one message; large entries are shared, not copied. */
export function welcomeParts(entries: StoredEntry[], awareness: string[], lastChange: number): Buffer[] {
  const rest = JSON.stringify({ awareness, lastChange }).slice(1);
  return inChunks([
    Buffer.from('{"t":"welcome","entries":['),
    ...entries.flatMap(({ json }, i) => (i === 0 ? [json] : [COMMA, json])),
    Buffer.from(`],${rest}`),
  ]);
}
