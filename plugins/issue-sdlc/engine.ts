// Pure, deterministic workflow transitions. Pi Roam's thing value transaction supplies durability; this module has no
// I/O and no credentials. Every function that changes a run only appends to its event log and keeps old versions and
// attempts intact. Callers must treat issue text, prompts, artifacts and event data as untrusted data.

import type {
	Actor,
	Approval,
	Artifact,
	Blocker,
	DeadLetter,
	Node,
	NodeAttempt,
	NodeState,
	RunInput,
	RunValue,
	WorkflowVersion,
} from "./model.ts";

export class WorkflowError extends Error {
	constructor(message: string) {
		super(`sdlc: ${message}`);
		this.name = "WorkflowError";
	}
}

const SERVER: Actor = { kind: "server" };
const DEFAULT_ATTEMPTS = 3;

function required(condition: unknown, message: string): asserts condition {
	if (!condition) throw new WorkflowError(message);
}

function cloneNode(node: Node): Node {
	return { ...node, dependsOn: [...node.dependsOn] };
}

function hashText(text: string): string {
	// FNV-1a, fixed width: signatures stay small even when a prompt is large.
	let hash = 0x811c9dc5;
	for (let index = 0; index < text.length; index += 1) {
		hash ^= text.charCodeAt(index);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, "0");
}

/** A stable identity for carrying a node's result across a graph version. */
export function nodeSignature(node: Node): string {
	return JSON.stringify([
		node.id,
		node.kind,
		[...node.dependsOn].sort(),
		node.gate ?? "none",
		node.optional ?? false,
		node.timeoutMs ?? null,
		node.maxAttempts ?? null,
		hashText(node.prompt ?? ""),
	]);
}

/** Canonical, complete graph data bound to a graph approval. It is stored rather than hashed so approval cannot be
 * replayed for a different graph through a hash collision. Oversized graphs are refused by the schema. */
export function canonicalGraph(nodes: readonly Node[]): string {
	return JSON.stringify(
		nodes.map((node) => ({
			id: node.id,
			kind: node.kind,
			title: node.title,
			dependsOn: [...node.dependsOn].sort(),
			gate: node.gate ?? "none",
			optional: node.optional ?? false,
			timeoutMs: node.timeoutMs ?? null,
			maxAttempts: node.maxAttempts ?? null,
			prompt: node.prompt ?? "",
		})),
	);
}

/** Execution-relevant identity; titles are presentation-only. Compare actual fields as well as the compact signature
 * so a hash collision can never authorize a running-node change or carry a result across different work. */
function sameExecutionNode(a: Node, b: Node): boolean {
	return (
		a.id === b.id &&
		a.kind === b.kind &&
		JSON.stringify([...a.dependsOn].sort()) === JSON.stringify([...b.dependsOn].sort()) &&
		(a.gate ?? "none") === (b.gate ?? "none") &&
		(a.optional ?? false) === (b.optional ?? false) &&
		(a.timeoutMs ?? null) === (b.timeoutMs ?? null) &&
		(a.maxAttempts ?? null) === (b.maxAttempts ?? null) &&
		(a.prompt ?? "") === (b.prompt ?? "")
	);
}

/** Validate ids, dependencies and acyclicity before a graph becomes durable. */
export function validateGraph(nodes: readonly Node[]): void {
	required(nodes.length > 0, "a graph needs at least one node");
	const ids = new Set<string>();
	for (const node of nodes) {
		required(!ids.has(node.id), `duplicate node id ${node.id}`);
		ids.add(node.id);
		required(node.id.length > 0 && node.id === node.id.trim(), `invalid node id ${node.id}`);
	}
	for (const node of nodes) {
		for (const dependency of node.dependsOn) {
			required(ids.has(dependency), `node ${node.id} depends on unknown node ${dependency}`);
			required(dependency !== node.id, `node ${node.id} depends on itself`);
		}
	}
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const visiting = new Set<string>();
	const visited = new Set<string>();
	const visit = (id: string): void => {
		if (visiting.has(id)) throw new WorkflowError(`graph contains a dependency cycle at ${id}`);
		if (visited.has(id)) return;
		visiting.add(id);
		for (const dependency of byId.get(id)?.dependsOn ?? []) visit(dependency);
		visiting.delete(id);
		visited.add(id);
	};
	for (const node of nodes) visit(node.id);
}

function initialState(node: Node, version: number, execution = version): NodeState {
	return { nodeId: node.id, version, status: "pending", signature: nodeSignature(node), execution };
}

function append(
	run: RunValue,
	type: string,
	actor: Actor,
	at: number,
	fields: {
		nodeId?: string;
		attempt?: number;
		version?: number;
		data?: unknown;
	} = {},
): void {
	const event = {
		seq: run.nextEvent,
		at,
		type,
		actor: { ...actor },
		...(fields.nodeId === undefined ? {} : { nodeId: fields.nodeId }),
		...(fields.attempt === undefined ? {} : { attempt: fields.attempt }),
		...(fields.version === undefined ? {} : { version: fields.version }),
		...(fields.data === undefined ? {} : { data: JSON.stringify(fields.data) }),
	};
	run.events.push(event);
	run.nextEvent += 1;
}

function currentVersion(run: RunValue): WorkflowVersion {
	const version = run.versions.find((candidate) => candidate.version === run.currentVersion);
	required(version !== undefined, `graph version ${run.currentVersion} is missing`);
	return version;
}

function currentNode(run: RunValue, nodeId: string): Node {
	const node = currentVersion(run).nodes.find((candidate) => candidate.id === nodeId);
	required(node !== undefined, `node ${nodeId} is not in the current graph`);
	return node;
}

function stateOf(run: RunValue, nodeId: string): NodeState {
	const state = run.states.find((candidate) => candidate.nodeId === nodeId);
	required(state !== undefined, `node ${nodeId} has no current state`);
	return state;
}

function attemptsOf(run: RunValue, nodeId: string): NodeAttempt[] {
	return run.attempts.filter((attempt) => attempt.nodeId === nodeId);
}

function openBlockers(run: RunValue, nodeId: string): Blocker[] {
	return run.blockers.filter((blocker) => blocker.nodeId === nodeId && blocker.resolvedAt === undefined);
}

function stateExecution(state: NodeState): number {
	return state.execution ?? state.version;
}

function attemptExecution(attempt: NodeAttempt): number {
	return attempt.execution ?? attempt.version;
}

/** Whether the node at an attempt's graph version is the same executable work as the current node. Title-only edits
 * remain compatible; changing the prompt, dependencies or gates starts a new execution generation. */
function sameWorkAtVersion(run: RunValue, node: Node, version: number): boolean {
	const oldNode = run.versions
		.find((candidate) => candidate.version === version)
		?.nodes.find((candidate) => candidate.id === node.id);
	return oldNode !== undefined && nodeSignature(oldNode) === nodeSignature(node) && sameExecutionNode(oldNode, node);
}

function attemptApplies(run: RunValue, node: Node, attempt: NodeAttempt): boolean {
	return (
		attempt.nodeId === node.id &&
		attemptExecution(attempt) === stateExecution(stateOf(run, node.id)) &&
		sameWorkAtVersion(run, node, attempt.version)
	);
}

function executionAttemptsOf(run: RunValue, node: Node): NodeAttempt[] {
	return run.attempts.filter((attempt) => attemptApplies(run, node, attempt));
}

function deadLetterApplies(run: RunValue, dead: DeadLetter): boolean {
	const node = currentVersion(run).nodes.find((candidate) => candidate.id === dead.nodeId);
	const attempt = run.attempts.find((candidate) => candidate.id === dead.attempt);
	return (
		node !== undefined &&
		attempt !== undefined &&
		(dead.execution ?? attemptExecution(attempt)) === stateExecution(stateOf(run, node.id)) &&
		sameWorkAtVersion(run, node, attempt.version)
	);
}

function approvedForNode(run: RunValue, node: Node): boolean {
	if (node.gate !== "human") return true;
	return run.approvals.some(
		(approval) =>
			approval.kind === "execute" &&
			approval.nodeId === node.id &&
			approval.version === run.currentVersion &&
			approval.status === "approved",
	);
}

function dependencyDone(run: RunValue, node: Node): boolean {
	return node.dependsOn.every((id) => {
		const dependency = currentVersion(run).nodes.find((candidate) => candidate.id === id);
		if (dependency === undefined) return false;
		const state = stateOf(run, id);
		return (
			state.status === "succeeded" ||
			(dependency.optional === true && (state.status === "skipped" || state.status === "cancelled"))
		);
	});
}

function retryExhausted(run: RunValue, node: Node): boolean {
	const deadLetters = run.deadLetters.filter((dead) => dead.nodeId === node.id && deadLetterApplies(run, dead));
	const latest = deadLetters.at(-1);
	// An unreplayed dead letter waits for an explicit replay. After a replay, only attempts in that new cycle count
	// toward maxAttempts; an old replay must not disable the limit forever.
	if (latest?.replayedAt === undefined && latest !== undefined) return true;
	const cycle =
		latest === undefined
			? executionAttemptsOf(run, node)
			: executionAttemptsOf(run, node).filter((attempt) => attempt.id > latest.attempt);
	return cycle.length >= (node.maxAttempts ?? DEFAULT_ATTEMPTS);
}

/** Reconcile the coarse run status without blocking independent ready branches. */
export function reconcile(run: RunValue): void {
	if (run.status === "cancelled") return;
	const states = run.states;
	if (states.length > 0 && states.every((state) => ["succeeded", "skipped", "cancelled"].includes(state.status))) {
		run.status = "completed";
		return;
	}
	const running = states.some((state) => state.status === "running");
	const ready = states.some((state) => {
		const node = currentVersion(run).nodes.find((candidate) => candidate.id === state.nodeId);
		return (
			node !== undefined &&
			["pending", "failed", "ready"].includes(state.status) &&
			dependencyDone(run, node) &&
			openBlockers(run, state.nodeId).length === 0 &&
			approvedForNode(run, node) &&
			!retryExhausted(run, node)
		);
	});
	run.status =
		!running && !ready && states.some((state) => ["blocked", "pending", "failed"].includes(state.status))
			? "blocked"
			: "active";
}

/** The value before a make's `making` hook starts its real first value. It is never a usable run. */
export function emptyRun(): RunValue {
	const run = createRun(
		{ name: "Untitled", nodes: [{ id: "bootstrap", kind: "custom", title: "Bootstrap", dependsOn: [] }] },
		0,
	);
	run.status = "draft";
	run.events = [];
	run.nextEvent = 1;
	return run;
}

/** Create a durable run value and its immutable first graph version. */
export function createRun(input: RunInput, at = Date.now(), actor: Actor = SERVER): RunValue {
	validateGraph(input.nodes);
	const nodes = input.nodes.map(cloneNode);
	const version: WorkflowVersion = { version: 1, nodes, reason: "initial graph", createdAt: at };
	const run: RunValue = {
		name: input.name,
		status: "active",
		...(input.source === undefined ? {} : { source: { ...input.source } }),
		currentVersion: 1,
		versions: [version],
		states: nodes.map((node) => initialState(node, 1)),
		attempts: [],
		artifacts: [],
		blockers: [],
		approvals: [],
		deadLetters: [],
		events: [],
		nextAttempt: 1,
		nextArtifact: 1,
		nextBlocker: 1,
		nextApproval: 1,
		nextDeadLetter: 1,
		nextEvent: 1,
		createdAt: at,
		updatedAt: at,
	};
	append(run, "run.created", actor, at, { version: 1, data: { source: input.source ?? { kind: "manual" } } });
	reconcile(run);
	return run;
}

/** Nodes that can be claimed now. A blocked branch does not stop independent branches. */
export function readyNodes(run: RunValue, at = Date.now()): { nodes: Node[]; states: NodeState[] } {
	void at;
	if (run.status === "cancelled" || run.status === "completed" || run.status === "failed")
		return { nodes: [], states: [] };
	const nodes: Node[] = [];
	const states: NodeState[] = [];
	for (const node of currentVersion(run).nodes) {
		const state = stateOf(run, node.id);
		if (!["pending", "ready", "failed"].includes(state.status)) continue;
		if (!dependencyDone(run, node) || openBlockers(run, node.id).length > 0 || !approvedForNode(run, node)) continue;
		if (retryExhausted(run, node)) continue;
		nodes.push(cloneNode(node));
		states.push({ ...state, status: "ready" });
	}
	return { nodes, states };
}

/** Atomically claim one ready node and append its first running attempt. */
export function claimNode(
	run: RunValue,
	nodeId: string,
	actor: Actor,
	at = Date.now(),
	subagent?: string,
): { attempt: NodeAttempt; node: Node } {
	required(run.status !== "cancelled" && run.status !== "completed", "run is not active");
	const node = currentNode(run, nodeId);
	const ready = readyNodes(run, at).nodes.some((candidate) => candidate.id === nodeId);
	required(ready, `node ${nodeId} is not ready`);
	const state = stateOf(run, nodeId);
	required(state.status !== "running", `node ${nodeId} is already running`);
	const number = attemptsOf(run, nodeId).length + 1;
	const replay = run.deadLetters
		.filter((dead) => dead.nodeId === nodeId && dead.replayedAt !== undefined && deadLetterApplies(run, dead))
		.at(-1);
	const replayOf =
		replay !== undefined && !run.attempts.some((attempt) => attempt.nodeId === nodeId && attempt.id > replay.attempt)
			? replay.attempt
			: undefined;
	const attempt: NodeAttempt = {
		id: run.nextAttempt++,
		nodeId,
		version: run.currentVersion,
		number,
		status: "running",
		execution: stateExecution(state),
		startedAt: at,
		...(replayOf === undefined ? {} : { replayOf }),
		...(subagent === undefined ? {} : { subagent }),
	};
	run.attempts.push(attempt);
	state.status = "running";
	state.attempt = number;
	state.signature = nodeSignature(node);
	append(run, "attempt.started", actor, at, { nodeId, attempt: attempt.id, version: attempt.version });
	reconcile(run);
	return { attempt: { ...attempt }, node: cloneNode(node) };
}

function deadLetter(run: RunValue, attempt: NodeAttempt, reason: string, at: number): DeadLetter {
	const dead: DeadLetter = {
		id: run.nextDeadLetter++,
		nodeId: attempt.nodeId,
		attempt: attempt.id,
		execution: attemptExecution(attempt),
		reason,
		at,
	};
	run.deadLetters.push(dead);
	return dead;
}

/** Finish a running attempt, recording an optional immutable artifact and scheduling any retry. */
export function finishAttempt(
	run: RunValue,
	attemptId: number,
	outcome: "succeeded" | "failed" | "cancelled",
	actor: Actor,
	at = Date.now(),
	error?: string,
	artifact?: Pick<Artifact, "kind" | "uri" | "content">,
): void {
	const attempt = run.attempts.find((candidate) => candidate.id === attemptId);
	required(attempt !== undefined && attempt.status === "running", `attempt ${attemptId} is not running`);
	const node = currentVersion(run).nodes.find((candidate) => candidate.id === attempt.nodeId);
	required(node !== undefined, `node ${attempt.nodeId} was removed while running`);
	const state = stateOf(run, attempt.nodeId);
	required(state.status === "running", `node ${attempt.nodeId} is not running`);
	attempt.status = outcome === "failed" && retryExhausted(run, node) ? "dead" : outcome;
	attempt.finishedAt = at;
	if (error !== undefined) attempt.error = error;
	if (artifact !== undefined) {
		const recorded: Artifact = {
			id: run.nextArtifact++,
			nodeId: node.id,
			attempt: attempt.id,
			version: attempt.version,
			kind: artifact.kind,
			uri: artifact.uri,
			...(artifact.content === undefined ? {} : { content: artifact.content }),
			createdAt: at,
		};
		run.artifacts.push(recorded);
	}
	if (outcome === "succeeded") {
		state.status = "succeeded";
	} else if (outcome === "failed") {
		state.status = "failed";
		if (attempt.status === "dead") {
			const dead = deadLetter(run, attempt, error ?? "attempt exhausted", at);
			append(run, "dead_letter.created", actor, at, {
				nodeId: node.id,
				attempt: attempt.id,
				version: attempt.version,
				data: { deadLetter: dead.id },
			});
		}
	} else {
		state.status = "cancelled";
	}
	append(run, `attempt.${outcome}`, actor, at, { nodeId: node.id, attempt: attempt.id, version: attempt.version });
	reconcile(run);
}

function highImpact(before: readonly Node[], after: readonly Node[]): boolean {
	const oldById = new Map(before.map((node) => [node.id, node]));
	const newById = new Map(after.map((node) => [node.id, node]));
	for (const id of new Set([...oldById.keys(), ...newById.keys()])) {
		const oldNode = oldById.get(id);
		const newNode = newById.get(id);
		if (oldNode === undefined || newNode === undefined) return true;
		if (!sameExecutionNode(oldNode, newNode)) return true;
	}
	return false;
}

/** Add an immutable graph version. High-impact changes need a person-approved graph approval for this version. */
export function adaptGraph(
	run: RunValue,
	nodes: readonly Node[],
	reason: string,
	actor: Actor,
	at = Date.now(),
): number {
	validateGraph(nodes);
	const before = currentVersion(run);
	const oldById = new Map(before.nodes.map((node) => [node.id, node]));
	for (const state of run.states) {
		if (state.status !== "running") continue;
		const oldNode = oldById.get(state.nodeId);
		const newNode = nodes.find((node) => node.id === state.nodeId);
		required(oldNode !== undefined && newNode !== undefined, `running node ${state.nodeId} cannot be removed`);
		required(
			nodeSignature(oldNode) === nodeSignature(newNode) && sameExecutionNode(oldNode, newNode),
			`running node ${state.nodeId} cannot change`,
		);
	}
	const impact = highImpact(before.nodes, nodes);
	let approval: Approval | undefined;
	if (impact) {
		const graph = canonicalGraph(nodes);
		approval = run.approvals.find(
			(candidate) =>
				candidate.kind === "graph" &&
				candidate.version === run.currentVersion &&
				candidate.status === "approved" &&
				candidate.decidedBy?.kind === "person" &&
				candidate.graph === graph,
		);
		required(
			approval !== undefined,
			"high-impact graph adaptation requires a person-approved approval of this exact graph",
		);
	}
	const version = run.currentVersion + 1;
	const next: WorkflowVersion = {
		version,
		baseVersion: run.currentVersion,
		nodes: nodes.map(cloneNode),
		reason,
		createdAt: at,
	};
	const nextStates: NodeState[] = next.nodes.map((node) => {
		const oldState = run.states.find((candidate) => candidate.nodeId === node.id);
		const oldNode = oldById.get(node.id);
		if (
			oldState === undefined ||
			oldNode === undefined ||
			oldState.signature !== nodeSignature(node) ||
			!sameExecutionNode(oldNode, node)
		)
			return initialState(node, version);
		const carry = (): NodeState => ({
			...oldState,
			version,
			signature: nodeSignature(node),
			execution: stateExecution(oldState),
		});
		if (oldState.status === "running") return carry();
		if (oldState.status === "blocked" && openBlockers(run, node.id).length > 0) return carry();
		if (oldState.status === "succeeded") {
			const dependenciesDone = node.dependsOn.every((id) => {
				const dependency = next.nodes.find((candidate) => candidate.id === id);
				const oldDependency = oldById.get(id);
				const oldDependencyState = run.states.find((candidate) => candidate.nodeId === id);
				return (
					dependency !== undefined &&
					oldDependency !== undefined &&
					oldDependencyState !== undefined &&
					oldDependencyState.signature === nodeSignature(dependency) &&
					sameExecutionNode(oldDependency, dependency) &&
					(oldDependencyState.status === "succeeded" ||
						(dependency.optional === true && oldDependencyState.status === "cancelled"))
				);
			});
			return dependenciesDone ? carry() : initialState(node, version);
		}
		if (oldState.status === "failed") return carry();
		if (oldState.status === "cancelled") return initialState(node, version);
		return initialState(node, version, stateExecution(oldState));
	});
	run.versions.push(next);
	run.currentVersion = version;
	run.states = nextStates;
	append(run, "graph.adapted", actor, at, {
		version,
		data: { highImpact: impact, approval: approval?.id, reason },
	});
	reconcile(run);
	return version;
}

export function blockNode(run: RunValue, nodeId: string, reason: string, actor: Actor, at = Date.now()): Blocker {
	currentNode(run, nodeId);
	const state = stateOf(run, nodeId);
	required(state.status !== "running", `cannot block running node ${nodeId}`);
	const blocker: Blocker = { id: run.nextBlocker++, nodeId, reason, createdAt: at };
	run.blockers.push(blocker);
	state.status = "blocked";
	append(run, "node.blocked", actor, at, { nodeId, data: { blocker: blocker.id, reason } });
	reconcile(run);
	return { ...blocker };
}

export function unblockNode(run: RunValue, nodeId: string, actor: Actor, at = Date.now()): void {
	currentNode(run, nodeId);
	const blockers = openBlockers(run, nodeId);
	required(blockers.length > 0, `node ${nodeId} has no open blocker`);
	for (const blocker of blockers) blocker.resolvedAt = at;
	stateOf(run, nodeId).status = "pending";
	append(run, "node.unblocked", actor, at, { nodeId, data: { blockers: blockers.map((blocker) => blocker.id) } });
	reconcile(run);
}

export function requestApproval(
	run: RunValue,
	kind: Approval["kind"],
	nodeId: string | undefined,
	question: string,
	actor: Actor,
	at = Date.now(),
	graph?: readonly Node[],
): Approval {
	if (nodeId !== undefined) currentNode(run, nodeId);
	if (kind === "graph") required(graph !== undefined, "a graph approval needs the exact proposed nodes");
	if (graph !== undefined) validateGraph(graph);
	const approval: Approval = {
		id: run.nextApproval++,
		kind,
		...(nodeId === undefined ? {} : { nodeId }),
		version: run.currentVersion,
		status: "pending",
		question,
		...(graph === undefined ? {} : { graph: canonicalGraph(graph) }),
		requestedBy: { ...actor },
		createdAt: at,
	};
	run.approvals.push(approval);
	append(run, "approval.requested", actor, at, {
		...(nodeId === undefined ? {} : { nodeId }),
		version: approval.version,
		data: { approval: approval.id, kind, graph: approval.graph },
	});
	reconcile(run);
	return { ...approval };
}

/** Records the requesting agent's request receipt without granting it approval authority. */
export function recordApprovalRequest(
	run: RunValue,
	approvalId: number,
	request: string,
	actor: Actor,
	at = Date.now(),
): void {
	required(
		actor.kind === "agent" && actor.session !== undefined,
		"only the requesting agent can record an approval request receipt",
	);
	const approval = run.approvals.find((candidate) => candidate.id === approvalId);
	required(approval !== undefined, `approval ${approvalId} not found`);
	if (approval.raisedRequest === request) return;
	required(approval.status === "pending", `approval ${approvalId} is not pending`);
	required(
		approval.requestedBy.kind === "agent" && approval.requestedBy.session === actor.session,
		"only the requesting agent can record its approval request receipt",
	);
	required(approval.request === undefined, `approval ${approvalId} already has a request`);
	required(approval.raisedRequest === undefined, `approval ${approvalId} already has a raised request`);
	required(request.length > 0 && request === request.trim(), "invalid approval request id");
	approval.raisedRequest = request;
	append(run, "approval.request_recorded", actor, at, {
		...(approval.nodeId === undefined ? {} : { nodeId: approval.nodeId }),
		version: approval.version,
		data: { approval: approval.id, request },
	});
}

/** Links the person-facing request after the worker raises it. The server validates the request before this transition. */
export function linkApprovalRequest(
	run: RunValue,
	approvalId: number,
	request: string,
	actor: Actor,
	at = Date.now(),
): void {
	required(
		actor.kind === "person" && actor.person !== undefined && actor.person.length > 0,
		"only a person can link an approval request",
	);
	const approval = run.approvals.find((candidate) => candidate.id === approvalId);
	required(approval !== undefined && approval.status === "pending", `approval ${approvalId} is not pending`);
	required(approval.request === undefined, `approval ${approvalId} already has a request`);
	required(
		approval.raisedRequest === undefined || approval.raisedRequest === request,
		"approval request binding changed",
	);
	required(request.length > 0 && request === request.trim(), "invalid approval request id");
	approval.request = request;
	approval.raisedRequest = request;
	append(run, "approval.request_linked", actor, at, {
		...(approval.nodeId === undefined ? {} : { nodeId: approval.nodeId }),
		version: approval.version,
		data: { approval: approval.id, request },
	});
}

export function resolveApproval(
	run: RunValue,
	approvalId: number,
	decision: "approved" | "rejected" | "withdrawn",
	actor: Actor,
	at = Date.now(),
	reason?: string,
): void {
	required(
		actor.kind === "person" && actor.person !== undefined && actor.person.length > 0,
		"only a person can resolve an approval",
	);
	const approval = run.approvals.find((candidate) => candidate.id === approvalId);
	required(approval !== undefined && approval.status === "pending", `approval ${approvalId} is not pending`);
	approval.status = decision;
	approval.decidedBy = { ...actor };
	approval.decidedAt = at;
	if (reason !== undefined) approval.reason = reason;
	append(run, `approval.${decision}`, actor, at, {
		...(approval.nodeId === undefined ? {} : { nodeId: approval.nodeId }),
		version: approval.version,
		data: { approval: approval.id, reason, request: approval.request },
	});
	reconcile(run);
}

export function replayDeadLetter(run: RunValue, deadLetterId: number, actor: Actor, at = Date.now()): void {
	const dead = run.deadLetters.find((candidate) => candidate.id === deadLetterId);
	required(dead !== undefined, `dead letter ${deadLetterId} not found`);
	required(dead.replayedAt === undefined, `dead letter ${deadLetterId} was already replayed`);
	const node = currentNode(run, dead.nodeId);
	required(deadLetterApplies(run, dead), `dead letter ${deadLetterId} belongs to different work`);
	const state = stateOf(run, node.id);
	required(
		state.status !== "running" && state.status !== "succeeded" && state.status !== "cancelled",
		`dead-letter node ${dead.nodeId} is not retryable`,
	);
	dead.replayedAt = at;
	state.status = "pending";
	append(run, "dead_letter.replayed", actor, at, {
		nodeId: dead.nodeId,
		attempt: dead.attempt,
		data: { deadLetter: dead.id },
	});
	reconcile(run);
}

export function cancelRun(run: RunValue, nodeId: string | undefined, actor: Actor, at = Date.now()): void {
	if (nodeId === undefined) {
		required(
			actor.kind === "person" && actor.person !== undefined && actor.person.length > 0,
			"only a person can cancel a whole run",
		);
		required(run.status !== "cancelled", "run is already cancelled");
		for (const attempt of run.attempts) {
			if (attempt.status === "running") {
				attempt.status = "cancelled";
				attempt.finishedAt = at;
			}
		}
		for (const state of run.states) if (state.status === "running") state.status = "cancelled";
		run.status = "cancelled";
		append(run, "run.cancelled", actor, at, { version: run.currentVersion });
		return;
	}
	currentNode(run, nodeId);
	const state = stateOf(run, nodeId);
	for (const attempt of run.attempts) {
		if (attempt.nodeId === nodeId && attempt.status === "running") {
			attempt.status = "cancelled";
			attempt.finishedAt = at;
		}
	}
	state.status = "cancelled";
	append(run, "node.cancelled", actor, at, { nodeId, version: run.currentVersion });
	reconcile(run);
}

/** Expire timed-out running attempts. There is no hidden timer: tick is called by the worker or an orchestrator. */
export function tickRun(run: RunValue, actor: Actor, at = Date.now()): number[] {
	const expired: number[] = [];
	for (const attempt of [...run.attempts]) {
		if (attempt.status !== "running") continue;
		const node = currentVersion(run).nodes.find((candidate) => candidate.id === attempt.nodeId);
		if (node?.timeoutMs === undefined) continue;
		if (at < attempt.startedAt + node.timeoutMs) continue;
		finishAttempt(run, attempt.id, "failed", actor, at, `timed out after ${node.timeoutMs} ms`);
		expired.push(attempt.id);
	}
	reconcile(run);
	return expired;
}

/** A small read model for a worker or a dashboard. */
export function runSummary(run: RunValue): {
	status: RunValue["status"];
	version: number;
	ready: number;
	running: number;
	blocked: number;
	approvals: number;
	deadLetters: number;
} {
	return {
		status: run.status,
		version: run.currentVersion,
		ready: readyNodes(run).nodes.length,
		running: run.states.filter((state) => state.status === "running").length,
		blocked: run.blockers.filter((blocker) => blocker.resolvedAt === undefined).length,
		approvals: run.approvals.filter((approval) => approval.status === "pending").length,
		deadLetters: run.deadLetters.filter((dead) => dead.replayedAt === undefined).length,
	};
}
