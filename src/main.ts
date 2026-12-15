import "./style.css";
import { setupCollaboration } from "./collabUi";
import { setupModeration } from "./moderationUi";
import { Controller } from "./controller";
import { setupDialogs } from "./dialogs";
import { setupFramesPanel } from "./framesPanel";
import { Renderer } from "./render";
import { welcome } from "./templates";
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

const workspace = await Workspace.load(welcome.load);
const renderer = new Renderer(document.querySelector<HTMLElement>("#stage")!);
const controller = new Controller(workspace.store, renderer);
workspace.beforeLeave(() => controller.finishEditing());
setupDialogs();
setupUi(workspace, controller, renderer);
setupFramesPanel(workspace, controller);
setupCollaboration(workspace, controller, renderer);
setupModeration(workspace, renderer, controller);
setupUpdateBar(workspace);
document.fonts.addEventListener("loadingdone", () => renderer.refitServedFonts());
controller.draw();
if (workspace.firstVisit) controller.fitToContent();
void requestPersistentStorage();
