import assert from "node:assert/strict";
import test from "node:test";
import type { Approval, Node, NodeAttempt } from "@walterra/pi-roam-plugin-sdlc/contract";
import { attemptText, decisionChoice, decisionText, evidenceFor, failureReason, nodeText } from "../projection.ts";

const node: Node = { id: "implement", kind: "implement", title: "Implement", dependsOn: [] };
const attempt: NodeAttempt = {
	id: 7,
	nodeId: "implement",
	version: 1,
	number: 2,
	status: "succeeded",
	startedAt: 1,
	finishedAt: 2,
};
const approval: Approval = {
	id: 3,
	kind: "graph",
	version: 1,
	status: "pending",
	question: "Add a PR stage?",
	requestedBy: { kind: "agent", session: "s1" },
	createdAt: 1,
};

test("projection text is deterministic and retries have distinct attempt identities", () => {
	assert.equal(nodeText("issue-1", node), "[sdlc:issue-1] implement: Implement");
	assert.equal(attemptText("issue-1", attempt), "[sdlc:issue-1] implement attempt 2 (#7)");
	assert.notEqual(attemptText("issue-1", attempt), attemptText("issue-1", { ...attempt, id: 8, number: 3 }));
	assert.equal(decisionText("issue-1", approval), "[sdlc:issue-1] approval 3: Add a PR stage?");
});

test("evidence includes the run, attempt and artifact and stays within tracker text limits", () => {
	const evidence = evidenceFor("issue-1", attempt, { uri: "artifact://patch/7" });
	assert.match(evidence, /run issue-1/);
	assert.match(evidence, /attempt 2 \(#7\) succeeded/);
	assert.ok(evidence.includes("artifact://patch/7"));
	assert.ok(evidenceFor("issue-1", { ...attempt, error: "x".repeat(5000) }).length <= 1900);
	const failed = { ...attempt, status: "failed" as const, error: "test failed" };
	assert.match(failureReason("issue-1", failed, { uri: "artifact://failure" }), /artifact:\/\/failure/);
	assert.ok(failureReason("issue-1", { ...failed, error: "x".repeat(5000) }).length <= 1900);
	assert.ok(nodeText("issue-1", { ...node, title: "x".repeat(5000) }).length <= 1900);
});

test("decision mirrors use explicit approve, reject and withdrawn choices", () => {
	assert.equal(decisionChoice(approval), "withdrawn");
	assert.equal(decisionChoice({ ...approval, status: "approved" }), "A");
	assert.equal(decisionChoice({ ...approval, status: "rejected" }), "B");
	assert.equal(decisionChoice({ ...approval, status: "withdrawn" }), "withdrawn");
});
