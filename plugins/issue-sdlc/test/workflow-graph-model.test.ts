import assert from "node:assert/strict";
import { it } from "node:test";
import type { Node } from "../contract.ts";
import { createRun } from "../engine.ts";
import { edgeActive, layoutRun, nodeActive, nodeDetail, nodeStatus, shortText } from "../workflow-graph-model.ts";

const nodes: Node[] = [
	{ id: "implement", kind: "implement", title: "Implement", dependsOn: [] },
	{ id: "docs", kind: "custom", title: "Docs", dependsOn: [] },
	{ id: "test", kind: "test", title: "Test", dependsOn: ["implement"] },
	{ id: "pr", kind: "pr", title: "Open PR", dependsOn: ["test", "docs"], gate: "human" },
];

it("lays out independent branches and dependencies deterministically", () => {
	const run = createRun({ name: "graph", nodes }, 0);
	const layout = layoutRun(run);
	assert.deepEqual(
		layout.nodes.map((item) => [item.node.id, item.level, item.x, item.y]),
		[
			["implement", 0, 20, 20],
			["docs", 0, 20, 132],
			["test", 1, 280, 20],
			["pr", 2, 540, 20],
		],
	);
	assert.equal(layout.edges.length, 3);
	assert.deepEqual(layout.edges[0], { from: "implement", to: "test" });
	assert.equal(layout.viewBox, "0 0 740 400");
});

it("maps durable node status, attempts, blockers, and edge activity", () => {
	const run = createRun({ name: "graph", nodes }, 0);
	const implement = run.states.find((state) => state.nodeId === "implement");
	const test = run.states.find((state) => state.nodeId === "test");
	assert.ok(implement !== undefined && test !== undefined);
	implement.status = "succeeded";
	test.status = "running";
	test.attempt = 2;
	run.blockers.push({ id: 1, nodeId: "pr", reason: "Needs review", createdAt: 1 });

	assert.equal(nodeStatus(run, "test"), "running");
	assert.equal(nodeActive(run, "implement"), false);
	assert.equal(nodeActive(run, "test"), true);
	assert.equal(nodeDetail(run, "test"), "attempt 2");
	assert.equal(nodeDetail(run, "pr"), "not started · Needs review");
	assert.equal(edgeActive(run, "implement"), true);
	assert.equal(edgeActive(run, "test"), false);
});

it("rejects unknown dependencies and cycles instead of producing a broken layout", () => {
	const unknown = createRun({ name: "unknown", nodes: [{ id: "a", kind: "custom", title: "A", dependsOn: [] }] }, 0);
	unknown.versions[0]!.nodes[0]!.dependsOn = ["missing"];
	assert.throws(() => layoutRun(unknown), /Unknown workflow node/);

	const cyclic = createRun(
		{
			name: "cyclic",
			nodes: [
				{ id: "a", kind: "custom", title: "A", dependsOn: [] },
				{ id: "b", kind: "custom", title: "B", dependsOn: [] },
			],
		},
		0,
	);
	cyclic.versions[0]!.nodes[0]!.dependsOn = ["b"];
	cyclic.versions[0]!.nodes[1]!.dependsOn = ["a"];
	assert.throws(() => layoutRun(cyclic), /cycle/);
});

it("bounds labels for SVG cards", () => {
	assert.equal(shortText("short"), "short");
	assert.equal(shortText("x".repeat(50), 10), `${"x".repeat(9)}…`);
});
