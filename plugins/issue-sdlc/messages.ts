import { issueSdlcPlugin } from "./plugin.ts";

export const messages = issueSdlcPlugin.messages({
	en: {
		tickRead: "Read",
		tickWrite: "Change",
		requestTitle: "SDLC approval",
		runTitle: "SDLC run",
		runView: "Run",
	},
});
