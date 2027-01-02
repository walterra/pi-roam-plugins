// The maker of this plugin's names. Keep this module independent of the other facets.
import { plugin } from "@earendil-works/pi-roam/v1";

export const issueSdlcPlugin = plugin("walterra.sdlc");

/** The app-wide, workspace-scoped workflows overview. */
export const WorkflowsApp = issueSdlcPlugin.app("workflows");
