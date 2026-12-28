import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Item } from "../src/board/model";

/** A board as IndexedDB held it, without its keys; `state` is base64. */
type StoredBoard = { id: string; name: string; view: { x: number; y: number; zoom: number }; updatedAt: number; state: string };

/**
 * What a released version of Tafel left behind after someone worked in it: two boards in the browser, the first of
 * them shared (its key and verifier in base64, and the relay's two files), and the second one exported.
 */
export type Release = {
  password: string;
  key: string;
  verifier: string;
  lastBoard: string;
  boards: [shared: StoredBoard, kept: StoredBoard];
  relay: { meta: { verifierHash: string; createdAt: number }; log: string };
  exported: { format: string; version: number; name: string; items: Item[] };
};

/** Recorded with the built page and relay of that release, so it is never generated or edited again. */
export const readRelease = (version: string): Release =>
  JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", `${version}.json`), "utf8")) as Release;
