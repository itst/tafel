import type { Controller } from "../canvas/controller";
import { $ } from "../dom";
import type { Renderer } from "../canvas/render";
import type { Workspace } from "../board/workspace";

const CURSOR_THROTTLE_MS = 50;

/** A chip for everyone else on the board, and their number. */
export function setupPeerChips(workspace: Workspace): void {
  const peerList = $<HTMLElement>("#peers");
  const store = workspace.store;
  let peerSignature = "";
  store.subscribe(() => {
    const signature = store.peers.map((peer) => `${peer.id}:${peer.name}:${peer.color}`).join("|");
    if (signature === peerSignature) return;
    peerSignature = signature;
    const chips = store.peers.map((peer) => {
      const chip = document.createElement("span");
      chip.className = "peer";
      chip.textContent = peer.name.slice(0, 1).toUpperCase();
      chip.title = peer.name;
      chip.style.background = peer.color;
      return chip;
    });
    if (chips.length > 0) {
      const count = document.createElement("span");
      count.className = "peer peer-count";
      count.textContent = String(chips.length);
      count.title = store.peers.map((peer) => peer.name).join(", ");
      chips.push(count);
    }
    peerList.replaceChildren(...chips);
  });
}

/** Shows the others where this person points, while the pointer is on the canvas and the page is in front. */
export function setupOwnCursor(workspace: Workspace, controller: Controller, renderer: Renderer): void {
  let lastCursorAt = 0;
  renderer.svg.addEventListener("pointermove", (e) => {
    if (e.timeStamp - lastCursorAt < CURSOR_THROTTLE_MS) return;
    lastCursorAt = e.timeStamp;
    workspace.setCursor(controller.viewport.toWorld(e));
  });
  const hideCursor = (): void => workspace.setCursor(undefined);
  renderer.svg.addEventListener("pointerleave", hideCursor);
  document.addEventListener("pointerout", (e) => {
    if (!e.relatedTarget) hideCursor();
  });
  window.addEventListener("blur", hideCursor);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hideCursor();
  });
}
