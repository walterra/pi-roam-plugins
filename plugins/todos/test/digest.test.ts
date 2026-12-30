// What the agent reads: the rules text and one tracker's digest (open work, pending decisions, unconfirmed outcomes).
import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDigest, MAX_DIGEST_ITEMS, RULES } from "../digest.ts";
import { applyOp, askDecision, emptyTracker, resolveDecision } from "../rules.ts";

const OPTIONS = [
	{ key: "A", label: "one" },
	{ key: "B", label: "two" },
];

test("the rules give decide-ask precedence and forbid listing requested work under next", () => {
	assert.match(RULES, /PRECEDENCE/);
	assert.match(RULES, /decide-ask/);
	assert.match(RULES, /Complete all work the person already requested/);
});

test("an empty tracker tells the agent to plan into it; all done says so", () => {
	assert.match(formatDigest("x", emptyTracker()), /^tracker x: 0\/0 done\nthis tracker is empty/);
	const tracker = emptyTracker();
	applyOp(tracker, { op: "add", text: "a" });
	applyOp(tracker, { op: "check", id: 1, evidence: "e" });
	assert.match(formatDigest("x", tracker), /^tracker x: 1\/1 done; no open items/);
});

test("the digest lists open items only, children under open parents", () => {
	const tracker = emptyTracker();
	applyOp(tracker, { op: "add", text: "parent" });
	applyOp(tracker, { op: "split", id: 1, texts: ["c1", "c2"] });
	applyOp(tracker, { op: "check", id: 2, evidence: "e" });
	const digest = formatDigest("n", tracker);
	assert.match(digest, /1\/3 done/);
	assert.ok(!digest.includes("c1"));
	assert.ok(digest.includes("  [ ] #3 c2"));
});

test("a person's item is marked, and the digest is capped with a count of the rest", () => {
	const tracker = emptyTracker();
	applyOp(tracker, { op: "add", text: "mine", by: "user" });
	for (let i = 0; i < MAX_DIGEST_ITEMS + 4; i++) applyOp(tracker, { op: "add", text: `item ${i}` });
	const lines = formatDigest("n", tracker).split("\n");
	assert.ok(lines.includes("[ ] #1 mine [added by user]"));
	assert.equal(lines.length, 1 + MAX_DIGEST_ITEMS + 1);
	assert.match(lines.at(-1) ?? "", /5 more open/);
});

test("the digest lists pending decisions with options and unconfirmed assumptions only", () => {
	const tracker = emptyTracker();
	applyOp(tracker, { op: "add", text: "a" });
	askDecision(tracker, { question: "pick?", options: OPTIONS, blocks: [1] });
	askDecision(tracker, { question: "assumed?", options: OPTIONS });
	askDecision(tracker, { question: "settled?", options: OPTIONS });
	resolveDecision(tracker, { id: 2, chosen: "A", decidedBy: "agent-assumed", decidedVia: "chat" });
	resolveDecision(tracker, { id: 3, chosen: "A", decidedBy: "user", decidedVia: "chat" });
	const digest = formatDigest("x", tracker);
	assert.match(digest, /decisions:/);
	assert.match(digest, /d-1 \[pending\] pick\? blocks #1/);
	assert.match(digest, /A: one/);
	assert.match(digest, /d-2 .*unconfirmed/);
	assert.doesNotMatch(digest, /settled/);
});

test("the digest depends on the content alone, so a prompt section does not change by itself", () => {
	const tracker = emptyTracker();
	applyOp(tracker, { op: "add", text: "a" });
	assert.equal(formatDigest("x", tracker), formatDigest("x", structuredClone(tracker)));
});
