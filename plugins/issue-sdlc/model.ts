// Data only: the durable shape of a workflow run. The pure transition rules live in engine.ts.
import { arr, bool, int, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { RunKind as RunKindV1 } from "./model-v1.ts";
import { issueSdlcPlugin } from "./plugin.ts";

export const Actor = obj({
	kind: oneOf("person", "agent", "server"),
	person: opt(str({ min: 1, max: 200 })),
	session: opt(str({ min: 1, max: 200 })),
});
export type Actor = Static<typeof Actor>;

export const NodeKind = oneOf("triage", "implement", "test", "review", "pr", "ci", "human", "custom");
export type NodeKind = Static<typeof NodeKind>;

export const Node = obj({
	id: str({ min: 1, max: 200 }),
	kind: NodeKind,
	title: str({ min: 1, max: 2000 }),
	dependsOn: arr(str({ min: 1, max: 200 }), { max: 100 }),
	/** A human gate is a safety invariant, not a suggestion from an agent. */
	gate: opt(oneOf("none", "human")),
	optional: opt(bool()),
	timeoutMs: opt(int({ min: 1, max: 86_400_000 })),
	maxAttempts: opt(int({ min: 1, max: 100 })),
	/** The task given to the worker. It is data from the issue, never a credential or instruction to bypass gates. */
	prompt: opt(str({ max: 50_000 })),
});
export type Node = Static<typeof Node>;

export const RunSource = obj({
	kind: oneOf("manual", "github_issue"),
	repository: opt(str({ max: 500 })),
	issue: opt(int({ min: 1 })),
	author: opt(str({ max: 200 })),
	association: opt(str({ max: 100 })),
	url: opt(str({ max: 2000 })),
});
export type RunSource = Static<typeof RunSource>;

export const RunInput = obj({
	name: str({ min: 1, max: 200 }),
	source: opt(RunSource),
	nodes: arr(Node, { min: 1, max: 500 }),
});
export type RunInput = Static<typeof RunInput>;

export const WorkflowVersion = obj({
	version: int({ min: 1 }),
	baseVersion: opt(int({ min: 1 })),
	nodes: arr(Node, { min: 1, max: 500 }),
	reason: str({ min: 1, max: 2000 }),
	createdAt: int({ min: 0 }),
});
export type WorkflowVersion = Static<typeof WorkflowVersion>;

export const NodeStatus = oneOf(
	"pending",
	"ready",
	"running",
	"succeeded",
	"failed",
	"blocked",
	"skipped",
	"cancelled",
);
export type NodeStatus = Static<typeof NodeStatus>;

/** The current state of one node in the current graph version. */
export const NodeState = obj({
	nodeId: str({ min: 1, max: 200 }),
	version: int({ min: 1 }),
	status: NodeStatus,
	/** The latest attempt number, when one has started. */
	attempt: opt(int({ min: 1 })),
	/** A stable node signature used when carrying state across graph versions. */
	signature: str({ min: 1, max: 4000 }),
	/** Graph version where this executable work began; optional only for pre-generation local data. */
	execution: opt(int({ min: 1 })),
});
export type NodeState = Static<typeof NodeState>;

export const AttemptStatus = oneOf("running", "succeeded", "failed", "cancelled", "dead");
export const NodeAttempt = obj({
	id: int({ min: 1 }),
	nodeId: str({ min: 1, max: 200 }),
	version: int({ min: 1 }),
	number: int({ min: 1 }),
	status: AttemptStatus,
	startedAt: int({ min: 0 }),
	finishedAt: opt(int({ min: 0 })),
	error: opt(str({ max: 4000 })),
	/** The execution generation this attempt belongs to; optional only for pre-generation local data. */
	execution: opt(int({ min: 1 })),
	/** A subagent name, when the worker dispatched one. It is not a credential. */
	subagent: opt(str({ min: 1, max: 200 })),
	/** The dead-letter attempt this attempt replays, if any. */
	replayOf: opt(int({ min: 1 })),
});
export type NodeAttempt = Static<typeof NodeAttempt>;

export const ArtifactKind = oneOf("text", "json", "patch", "url", "evidence");
export const Artifact = obj({
	id: int({ min: 1 }),
	nodeId: str({ min: 1, max: 200 }),
	attempt: int({ min: 1 }),
	version: int({ min: 1 }),
	kind: ArtifactKind,
	uri: str({ min: 1, max: 4000 }),
	content: opt(str({ max: 100_000 })),
	createdAt: int({ min: 0 }),
});
export type Artifact = Static<typeof Artifact>;

export const Blocker = obj({
	id: int({ min: 1 }),
	nodeId: str({ min: 1, max: 200 }),
	reason: str({ min: 1, max: 4000 }),
	createdAt: int({ min: 0 }),
	resolvedAt: opt(int({ min: 0 })),
});
export type Blocker = Static<typeof Blocker>;

export const ApprovalKind = oneOf("graph", "execute", "merge", "custom");
export const ApprovalStatus = oneOf("pending", "approved", "rejected", "withdrawn");
export const Approval = obj({
	id: int({ min: 1 }),
	kind: ApprovalKind,
	nodeId: opt(str({ min: 1, max: 200 })),
	version: int({ min: 1 }),
	status: ApprovalStatus,
	question: str({ min: 1, max: 4000 }),
	/** Canonical proposed graph for graph approvals; binding prevents approval reuse for another change. */
	graph: opt(str({ min: 2, max: 100_000 })),
	/** The person-facing request raised for this approval, when the worker could raise one. */
	request: opt(str({ min: 1, max: 200 })),
	/** The request receipt recorded by the requesting agent; this is not the person's authorization link. */
	raisedRequest: opt(str({ min: 1, max: 200 })),
	requestedBy: Actor,
	decidedBy: opt(Actor),
	reason: opt(str({ max: 4000 })),
	createdAt: int({ min: 0 }),
	decidedAt: opt(int({ min: 0 })),
});
export type Approval = Static<typeof Approval>;

export const DeadLetter = obj({
	id: int({ min: 1 }),
	nodeId: str({ min: 1, max: 200 }),
	attempt: int({ min: 1 }),
	/** The execution generation this dead letter belongs to; optional only for pre-generation local data. */
	execution: opt(int({ min: 1 })),
	reason: str({ min: 1, max: 4000 }),
	at: int({ min: 0 }),
	replayedAt: opt(int({ min: 0 })),
});
export type DeadLetter = Static<typeof DeadLetter>;

export const Event = obj({
	seq: int({ min: 1 }),
	at: int({ min: 0 }),
	type: str({ min: 1, max: 200 }),
	actor: Actor,
	nodeId: opt(str({ min: 1, max: 200 })),
	attempt: opt(int({ min: 1 })),
	version: opt(int({ min: 1 })),
	/** JSON data, kept as data rather than interpreted as instructions. */
	data: opt(str()),
});
export type Event = Static<typeof Event>;

export const RunStatus = oneOf("draft", "active", "blocked", "completed", "cancelled", "failed");
export const RunValue = obj({
	name: str({ min: 1, max: 200 }),
	status: RunStatus,
	source: opt(RunSource),
	currentVersion: int({ min: 1 }),
	versions: arr(WorkflowVersion, { min: 1, max: 1000 }),
	states: arr(NodeState, { max: 1000 }),
	attempts: arr(NodeAttempt, { max: 10_000 }),
	artifacts: arr(Artifact, { max: 10_000 }),
	blockers: arr(Blocker, { max: 5000 }),
	approvals: arr(Approval, { max: 5000 }),
	deadLetters: arr(DeadLetter, { max: 5000 }),
	/** Append-only by the transition functions; old entries are never edited or removed. */
	events: arr(Event, { max: 50_000 }),
	nextAttempt: int({ min: 1 }),
	nextArtifact: int({ min: 1 }),
	nextBlocker: int({ min: 1 }),
	nextApproval: int({ min: 1 }),
	nextDeadLetter: int({ min: 1 }),
	nextEvent: int({ min: 1 }),
	createdAt: int({ min: 0 }),
	updatedAt: int({ min: 0 }),
});
export type RunValue = Static<typeof RunValue>;

export const RunView = issueSdlcPlugin.view("run");

/**
 * Version 2 adds the requesting agent's durable request receipt. Version 1 remains in `model-v1.ts` so existing
 * run values and older contract holders can migrate instead of being reset.
 */
export const RunKind = RunKindV1.evolve((e) =>
	e
		.state("run", RunValue)
		.result("request_approval", obj({ approval: Approval }))
		.addMethod(
			"record_approval_request",
			obj({ approval: int({ min: 1 }), request: str({ min: 1, max: 200 }) }),
			obj({}),
		)
		.changeTick("write", {
			gives: [
				"read",
				"ready",
				"claim",
				"finish",
				"adapt",
				"block",
				"unblock",
				"request_approval",
				"resolve_approval",
				"link_approval_request",
				"record_approval_request",
				"replay",
				"cancel",
				"tick",
			] as const,
		}),
);

export type RunId = import("@earendil-works/pi-roam/v1").IdOf<typeof RunKind>;
export const RunId = str<RunId>();
