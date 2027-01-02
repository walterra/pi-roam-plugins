// The run page and the person-facing approval request form.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { appView, requestForm, TaskAltIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { ApprovalForm } from "./approval-form.tsx";
import { RunKind, RunView } from "./contract.ts";
import { WorkflowsTile } from "./home-tile.tsx";
import { messages } from "./messages.ts";
import { issueSdlcPlugin, WorkflowsApp } from "./plugin.ts";
import { ApprovalRequest } from "./requests.ts";
import { RUN_READ, RunScreen } from "./run-view.tsx";
import { WorkflowsAppView } from "./workflows-app.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, RunKind, {
		title: messages.message("runTitle"),
		icon: TaskAltIcon,
		views: [{ id: RunView, title: messages.message("runView"), area: "main", component: RunScreen, read: RUN_READ }],
	});
	appView(self, {
		id: WorkflowsApp,
		title: messages.message("workflowsApp"),
		icon: TaskAltIcon,
		component: WorkflowsAppView,
	});
	homePart(self, {
		slot: "tile",
		part: issueSdlcPlugin.id("workflows-tile"),
		component: WorkflowsTile,
	});
	requestForm(self, ApprovalRequest, ApprovalForm);
});
