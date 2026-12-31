// The person-facing approval request. The server verifies this request's settled answer before the answering person
// can resolve the corresponding run approval; the request is not a substitute for the run's authorization checks.
import { int, obj, oneOf, opt, participant, str } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { RunId } from "./model.ts";
import { issueSdlcPlugin } from "./plugin.ts";

export const ApprovalRequest = issueSdlcPlugin.request("approval", {
	version: 1,
	input: obj({
		run: RunId,
		approval: int({ min: 1 }),
		question: str({ min: 1, max: 4000 }),
		graph: opt(str({ min: 2, max: 100_000 })),
	}),
	answer: obj({
		approval: int({ min: 1 }),
		decision: oneOf("approved", "rejected", "withdrawn"),
		reason: opt(str({ max: 4000 })),
	}),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	title: messages.message("requestTitle"),
	describe: ({ approval, question }) => `SDLC approval ${approval}: ${question}`,
	waiting: "Waiting for a person to answer the SDLC approval",
	toAgent: (outcome) =>
		outcome.kind === "resolved"
			? `A person answered SDLC approval request ${outcome.request}. The answering person can now resolve the matching run approval with that request id.`
			: undefined,
});
