import { BUILD_ID } from "../version";
import { isBuildId } from "../../shared/protocol";
import { serverConfig, servedByServer } from "../sharing/sync";

const UPDATE_CHECK_MS = 600_000;
const MIN_CHECK_GAP_MS = 5_000;

/** True when `live` is a real build other than this page's own `own` build and other than the one dismissed with Later. */
export const isNewerBuild = (own: string, live: string | undefined, dismissed: string | undefined): boolean =>
  isBuildId(own) && isBuildId(live) && live !== own && live !== dismissed;

/**
 * Wraps `run` so that calls start it at most once per `gapMs` (measured from the previous start) and never while the
 * previous run is still in flight; other calls do nothing. A failed run counts like any other.
 */
export function atMostEvery(gapMs: number, run: () => Promise<void>, now: () => number = Date.now): () => void {
  let running = false;
  let lastStart = -Infinity;
  return () => {
    if (running || now() - lastStart < gapMs) return;
    running = true;
    lastStart = now();
    run()
      .catch(() => undefined)
      .finally(() => (running = false));
  };
}

/**
 * Asks the relay for the live build whenever the tab is shown or gets focus (Safari may skip `visibilitychange` when
 * switching tabs, but fires `focus`), when the page is restored from the back/forward cache, and every 10 minutes while
 * the tab is visible; at most once per 5 seconds. Calls `onUpdate` with the build whenever it differs from this page's
 * build. Does nothing in `npm run dev` or a page opened from disk.
 */
export function watchForUpdates(onUpdate: (build: string) => void): void {
  if (!servedByServer() || !isBuildId(BUILD_ID)) return;
  const check = atMostEvery(MIN_CHECK_GAP_MS, async () => {
    const { build } = await serverConfig();
    if (build && isNewerBuild(BUILD_ID, build, undefined)) onUpdate(build);
  });
  const checkIfVisible = (): void => {
    if (!document.hidden) check();
  };
  document.addEventListener("visibilitychange", checkIfVisible);
  window.addEventListener("focus", checkIfVisible);
  window.addEventListener("pageshow", checkIfVisible);
  setInterval(checkIfVisible, UPDATE_CHECK_MS);
}
