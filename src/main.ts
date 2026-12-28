import "./style.css";
import { setupBoardKeys } from "./canvas/boardKeys";
import { setupCollaboration } from "./sharing/collabUi";
import { setupModeration } from "./session/moderationUi";
import { Controller } from "./canvas/controller";
import { setupDialogs } from "./ui/dialogs";
import { setupFramesPanel } from "./ui/framesPanel";
import { Renderer } from "./canvas/render";
import { welcome } from "./board/templates";
import { setupSidePanel } from "./ui/sidePanel";
import { setupUi } from "./ui/ui";
import { setupUpdateBar } from "./ui/updateBar";
import { Workspace } from "./board/workspace";
import { requestPersistentStorage } from "./board/db";
import { directoryUrl } from "./appPath";
import { localizePage } from "./localize";

const redirect = directoryUrl(location.href);
if (redirect) {
  location.replace(redirect);
  await new Promise(() => {});
}

localizePage(document);

/**
 * Reads the boards of this browser. When that fails, e.g. because the browser blocks storage for this site, a dialog
 * says so and tries again on request: without it the page would stay empty and silent.
 */
async function loadWorkspace(): Promise<Workspace> {
  const dialog = document.querySelector<HTMLDialogElement>("#storage-dialog")!;
  dialog.addEventListener("cancel", (event) => event.preventDefault());
  for (;;) {
    try {
      return await Workspace.load(welcome.load);
    } catch (error) {
      console.error("Tafel could not open the boards in this browser", error);
      dialog.showModal();
      await new Promise((closed) => dialog.addEventListener("close", closed, { once: true }));
    }
  }
}

const workspace = await loadWorkspace();
const renderer = new Renderer(document.querySelector<HTMLElement>("#stage")!);
const controller = new Controller(workspace.store, renderer);
workspace.beforeLeave(() => controller.finishEditing());
setupDialogs();
setupUi(workspace, controller, renderer);
setupBoardKeys(controller, renderer);
const sidePanel = setupSidePanel(workspace.store, controller);
setupFramesPanel(workspace, controller, sidePanel);
setupCollaboration(workspace, controller, renderer);
setupModeration(workspace, renderer, controller);
setupUpdateBar(workspace);
document.fonts.addEventListener("loadingdone", () => renderer.refitServedFonts());
controller.draw();
if (workspace.firstVisit) controller.viewport.fitToContent();
void requestPersistentStorage();
