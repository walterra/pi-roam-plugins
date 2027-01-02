import { issueSdlcPlugin } from "./plugin.ts";

export const messages = issueSdlcPlugin.messages({
	en: {
		tickRead: "Read",
		tickWrite: "Change",
		requestTitle: "SDLC approval",
		runTitle: "SDLC run",
		runView: "Run",
		workflowsApp: "Workflows",
		workflowsTitle: "SDLC workflows",
		searchWorkflows: "Search workflows",
		loadingWorkflows: "Loading workflows…",
		unavailableWorkflows: "Workflows are not available in this workspace.",
		noWorkflows: "No SDLC workflows in this workspace.",
		noWorkflowMatches: "No workflows match your search.",
	},
});
