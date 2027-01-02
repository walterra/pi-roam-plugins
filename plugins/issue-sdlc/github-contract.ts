// GitHub integration contracts. The durable run and approval schemas stay unchanged: a separate operation row binds
// the exact repository, branch, base, title, body and patch artifact to the existing person approval and request.
import {
	arr,
	int,
	json,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Actor, RunId } from "./model.ts";
import { issueSdlcPlugin } from "./plugin.ts";

export const GitHubRepository = str({
	min: 3,
	max: 200,
	pattern: "^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$",
});
export type GitHubRepository = Static<typeof GitHubRepository>;

export const GitHubIssue = obj({
	number: int({ min: 1 }),
	title: str({ min: 1, max: 2000 }),
	body: str({ max: 50_000 }),
	url: str({ min: 1, max: 2000 }),
	author: str({ min: 1, max: 200 }),
	association: str({ min: 1, max: 100 }),
});
export type GitHubIssue = Static<typeof GitHubIssue>;

/** The exact, person-visible GitHub write proposed by an SDLC run. */
export const GitHubPRRequest = obj({
	nodeId: str({ min: 1, max: 200 }),
	repository: GitHubRepository,
	issue: int({ min: 1 }),
	head: str({ min: 1, max: 200 }),
	base: str({ min: 1, max: 200 }),
	title: str({ min: 1, max: 200 }),
	body: str({ max: 2000 }),
	patchArtifact: int({ min: 1 }),
});
export type GitHubPRRequest = Static<typeof GitHubPRRequest>;

export const GitHubPR = obj({
	number: int({ min: 1 }),
	url: str({ min: 1, max: 2000 }),
	title: str({ min: 1, max: 200 }),
	head: str({ min: 1, max: 200 }),
	base: str({ min: 1, max: 200 }),
});
export type GitHubPR = Static<typeof GitHubPR>;

export const GitHubOperationStatus = oneOf("draft", "pending", "created", "failed");
export const GitHubOperation = obj({
	id: str({ min: 1, max: 200 }),
	run: RunId,
	approval: opt(int({ min: 1 })),
	request: opt(str({ min: 1, max: 200 })),
	requestedBy: Actor,
	data: GitHubPRRequest,
	status: GitHubOperationStatus,
	attempt: opt(int({ min: 1 })),
	pr: opt(GitHubPR),
	error: opt(str({ max: 4000 })),
	createdAt: int({ min: 0 }),
	updatedAt: int({ min: 0 }),
});
export type GitHubOperation = Static<typeof GitHubOperation>;

/** Server-side GitHub API and isolated write operations. No credential is returned to a worker. */
export const GitHubOperations = issueSdlcPlugin.remote("github-operations", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		list_issues: method(
			obj({
				repository: GitHubRepository,
				state: opt(oneOf("open", "closed", "all")),
				limit: opt(int({ min: 1, max: 100 })),
			}),
			obj({ issues: arr(GitHubIssue) }),
		),
		get_issue: method(obj({ repository: GitHubRepository, issue: int({ min: 1 }) }), GitHubIssue),
		/** Creates a draft operation before the existing SDLC approval request is raised. */
		create: method(obj({ run: RunId, data: GitHubPRRequest }), obj({ operation: str({ min: 1, max: 200 }) })),
		/** Binds the draft to the exact pending approval and its raised request receipt. */
		bind: method(
			obj({ operation: str({ min: 1, max: 200 }), approval: int({ min: 1 }), request: str({ min: 1, max: 200 }) }),
			obj({}),
		),
		/** Executes only after the person has approved that exact operation; retries return the same PR. */
		execute: method(obj({ operation: str({ min: 1, max: 200 }), attempt: int({ min: 1 }) }), GitHubPR),
		status: method(obj({ operation: str({ min: 1, max: 200 }) }), GitHubOperation),
	},
});

/** New table: adding it does not migrate any existing SDLC run or approval value. */
export const GitHubOperationStore = issueSdlcPlugin.local("github-operation-store", {
	version: 1,
	params: {},
	members: {
		get: method(obj({ id: str({ min: 1, max: 200 }) }), union([GitHubOperation, nul()])),
		put: method(GitHubOperation, obj({})),
	},
});

export const GitHubOperationRows = issueSdlcPlugin.table("github-operations", {
	version: 1,
	columns: {
		id: str(),
		value: json(GitHubOperation, { version: 1 }),
	},
	key: ["id"],
});
