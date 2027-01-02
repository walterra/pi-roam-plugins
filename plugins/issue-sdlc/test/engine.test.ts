import assert from "node:assert/strict";
import test from "node:test";
import {
	adaptGraph,
	blockNode,
	cancelRun,
	claimNode,
	createRun,
	finishAttempt,
	readyNodes,
	replayDeadLetter,
	requestApproval,
	resolveApproval,
	tickRun,
	unblockNode,
	validateGraph,
	WorkflowError,
} from "../engine.ts";
import type { Actor, Node, RunValue } from "../model.ts";

const agent: Actor = { kind: "agent", session: "session-1" };
const person: Actor = { kind: "person", person: "person-1" };

function node(id: string, dependsOn: string[] = [], extra: Partial<Node> = {}): Node {
	return { id, kind: "custom", title: id, dependsOn, ...extra };
}

function run(nodes: Node[]): RunValue {
	return createRun({ name: "test", nodes }, 0, agent);
}

function claim(runValue: RunValue, id: string, at = 1) {
	return claimNode(runValue, id, agent, at);
}

function succeed(runValue: RunValue, id: string, at = 2) {
	const attempt = claim(runValue, id, at - 1).attempt;
	finishAttempt(runValue, attempt.id, "succeeded", agent, at);
	return attempt;
}

test("graph validation rejects duplicate, unknown and cyclic dependencies", () => {
	assert.throws(() => validateGraph([node("a"), node("a")]), WorkflowError);
	assert.throws(() => validateGraph([node("a", ["missing"])]), WorkflowError);
	assert.throws(() => validateGraph([node("a", ["b"]), node("b", ["a"])]), WorkflowError);
	assert.throws(() => validateGraph([node(" a ")]), WorkflowError);
});

test("dependencies gate work while independent branches remain claimable", () => {
	const value = run([node("implement"), node("test", ["implement"]), node("docs")]);
	assert.deepEqual(
		readyNodes(value)
			.nodes.map((item) => item.id)
			.sort(),
		["docs", "implement"],
	);
	const first = claim(value, "implement");
	assert.equal(
		readyNodes(value).nodes.some((item) => item.id === "test"),
		false,
	);
	assert.equal(
		readyNodes(value).nodes.some((item) => item.id === "docs"),
		true,
	);
	finishAttempt(value, first.attempt.id, "succeeded", agent, 2, undefined, {
		kind: "patch",
		uri: "artifact://patch/1",
		content: "diff --git a/a b/a",
	});
	assert.equal(
		readyNodes(value).nodes.some((item) => item.id === "test"),
		true,
	);
	assert.equal(value.artifacts.length, 1);
	assert.equal(value.artifacts[0]?.version, 1);
	assert.equal(value.artifacts[0]?.attempt, first.attempt.id);
	assert.equal(value.events.at(-1)?.type, "attempt.succeeded");
});

test("failed attempts retry, then dead-letter and replay without erasing history", () => {
	const value = run([node("flaky", [], { maxAttempts: 1 })]);
	const first = claim(value, "flaky").attempt;
	finishAttempt(value, first.id, "failed", agent, 2, "boom", { kind: "text", uri: "artifact://failure" });
	assert.equal(value.attempts[0]?.status, "dead");
	assert.equal(value.artifacts[0]?.uri, "artifact://failure");
	assert.equal(value.deadLetters.length, 1);
	assert.equal(readyNodes(value).nodes.length, 0);
	const oldEvents = structuredClone(value.events);
	replayDeadLetter(value, value.deadLetters[0]!.id, agent, 3);
	assert.deepEqual(value.events.slice(0, oldEvents.length), oldEvents);
	assert.equal(readyNodes(value).nodes.length, 1);
	const second = claim(value, "flaky", 4).attempt;
	assert.equal(second.replayOf, first.id);
	finishAttempt(value, second.id, "succeeded", agent, 5);
	assert.equal(value.states[0]?.status, "succeeded");
	assert.equal(value.attempts.length, 2);
	assert.equal(value.deadLetters.length, 1);
});

test("each dead-letter replay starts a fresh bounded retry cycle", () => {
	const value = run([node("flaky", [], { maxAttempts: 1 })]);
	for (let cycle = 0; cycle < 2; cycle += 1) {
		const attempt = claim(value, "flaky", cycle * 3 + 1).attempt;
		finishAttempt(value, attempt.id, "failed", agent, cycle * 3 + 2, "boom");
		assert.equal(value.attempts.find((candidate) => candidate.id === attempt.id)?.status, "dead");
		assert.equal(value.deadLetters.length, cycle + 1);
		assert.equal(readyNodes(value).nodes.length, 0);
		replayDeadLetter(value, value.deadLetters.at(-1)!.id, agent, cycle * 3 + 3);
	}
	const third = claim(value, "flaky", 7).attempt;
	finishAttempt(value, third.id, "failed", agent, 8, "boom again");
	assert.equal(value.attempts.find((candidate) => candidate.id === third.id)?.status, "dead");
	assert.equal(value.deadLetters.length, 3);
	assert.equal(readyNodes(value).nodes.length, 0);
});

test("changing executable work starts a fresh retry cycle", () => {
	const value = run([node("flaky", [], { maxAttempts: 1, prompt: "old" })]);
	const first = claim(value, "flaky").attempt;
	finishAttempt(value, first.id, "failed", agent, 2, "old failure");
	const proposed = [node("flaky", [], { maxAttempts: 1, prompt: "new" })];
	const approval = requestApproval(value, "graph", undefined, "Change the work?", agent, 3, proposed);
	resolveApproval(value, approval.id, "approved", person, 4);
	adaptGraph(value, proposed, "new prompt", agent, 5);
	assert.equal(readyNodes(value).nodes.length, 1);
	const second = claim(value, "flaky", 6).attempt;
	assert.equal(second.replayOf, undefined);
	finishAttempt(value, second.id, "failed", agent, 7, "new failure");
	const reverted = [node("flaky", [], { maxAttempts: 1, prompt: "old" })];
	const revertApproval = requestApproval(value, "graph", undefined, "Revert the work?", agent, 8, reverted);
	resolveApproval(value, revertApproval.id, "approved", person, 9);
	adaptGraph(value, reverted, "revert prompt", agent, 10);
	assert.equal(readyNodes(value).nodes.length, 1);
	const third = claim(value, "flaky", 11).attempt;
	assert.equal(third.replayOf, undefined);
	assert.notEqual(third.execution, first.execution);
});

test("a blocked branch does not block an independent branch", () => {
	const value = run([node("a"), node("b")]);
	blockNode(value, "a", "waiting for credentials", agent, 1);
	assert.deepEqual(
		readyNodes(value).nodes.map((item) => item.id),
		["b"],
	);
	unblockNode(value, "a", agent, 2);
	assert.deepEqual(
		readyNodes(value)
			.nodes.map((item) => item.id)
			.sort(),
		["a", "b"],
	);
	assert.equal(value.blockers[0]?.resolvedAt, 2);
});

test("human gates require a person decision, not an agent self-approval", () => {
	const value = run([node("review", [], { gate: "human" })]);
	assert.equal(readyNodes(value).nodes.length, 0);
	const approval = requestApproval(value, "execute", "review", "Approve review?", agent, 1);
	assert.throws(() => resolveApproval(value, approval.id, "approved", agent, 2), WorkflowError);
	assert.throws(() => resolveApproval(value, approval.id, "approved", { kind: "person" }, 2), WorkflowError);
	resolveApproval(value, approval.id, "approved", person, 2);
	assert.equal(readyNodes(value).nodes.length, 1);
	claim(value, "review", 3);
	assert.equal(value.approvals[0]?.decidedBy?.kind, "person");
});

test("high-impact graph changes need approval of the exact graph and old versions stay immutable", () => {
	const value = run([node("implement")]);
	succeed(value, "implement");
	const before = structuredClone(value.versions[0]);
	const proposed = [node("implement"), node("pr", ["implement"], { kind: "pr" })];
	assert.throws(() => adaptGraph(value, proposed, "add PR", agent, 3), WorkflowError);
	const approval = requestApproval(value, "graph", undefined, "Add PR stage?", agent, 3, proposed);
	resolveApproval(value, approval.id, "approved", person, 4);
	assert.throws(
		() => adaptGraph(value, [node("implement"), node("other")], "different change", agent, 4),
		WorkflowError,
	);
	const version = adaptGraph(value, proposed, "add PR stage", agent, 5);
	assert.equal(version, 2);
	assert.deepEqual(value.versions[0], before);
	assert.equal(value.versions[1]?.nodes.length, 2);
	assert.equal(value.states.find((state) => state.nodeId === "implement")?.status, "succeeded");
	assert.equal(
		readyNodes(value).nodes.some((item) => item.id === "pr"),
		true,
	);
});

test("low-impact edits can adapt without approval but running nodes are protected", () => {
	const value = run([node("implement", [], { title: "old" })]);
	const version = adaptGraph(value, [node("implement", [], { title: "new" })], "rename", agent, 1);
	assert.equal(version, 2);
	const execution = value.states[0]?.execution;
	claim(value, "implement", 2);
	// Titles are presentation-only: a rename does not invalidate a running attempt.
	assert.equal(adaptGraph(value, [node("implement", [], { title: "running title" })], "rename running", agent, 3), 3);
	assert.equal(value.states[0]?.status, "running");
	assert.equal(value.states[0]?.execution, execution);
	assert.throws(
		() => adaptGraph(value, [node("implement", [], { prompt: "change the work" })], "change running", agent, 4),
		WorkflowError,
	);
	assert.throws(() => adaptGraph(value, [node("other")], "remove running", agent, 4), WorkflowError);
});

test("tick expires only attempts past their timeout", () => {
	const value = run([node("slow", [], { timeoutMs: 10, maxAttempts: 1 })]);
	claim(value, "slow", 0);
	assert.deepEqual(tickRun(value, agent, 9), []);
	assert.deepEqual(tickRun(value, agent, 10), [1]);
	assert.equal(value.attempts[0]?.status, "dead");
	assert.equal(value.deadLetters.length, 1);
});

test("whole-run cancellation is terminal and node cancellation preserves other branches", () => {
	const value = run([node("a"), node("b")]);
	claim(value, "a", 1);
	claimNode(value, "b", agent, 1);
	// The second claim is independent and is allowed while the first is running.
	assert.equal(value.attempts.length, 2);
	cancelRun(value, "a", agent, 2);
	assert.equal(value.states.find((state) => state.nodeId === "a")?.status, "cancelled");
	assert.equal(value.states.find((state) => state.nodeId === "b")?.status, "running");
	assert.throws(() => cancelRun(value, undefined, { kind: "person" }, 3), WorkflowError);
	cancelRun(value, undefined, person, 3);
	assert.equal(value.status, "cancelled");
	assert.equal(readyNodes(value).nodes.length, 0);
});
