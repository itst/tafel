import "./style.css";
import { setupBoardKeys } from "./boardKeys";
import { setupCollaboration } from "./collabUi";
import { setupModeration } from "./moderationUi";
import { Controller } from "./controller";
import { setupDialogs } from "./dialogs";
import { setupFramesPanel } from "./framesPanel";
import { Renderer } from "./render";
import { welcome } from "./templates";
import { setupSidePanel } from "./sidePanel";
import { setupUi } from "./ui";
import { setupUpdateBar } from "./updateBar";
import { Workspace } from "./workspace";
import { requestPersistentStorage } from "./db";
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
