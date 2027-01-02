import assert from "node:assert/strict";
import { it } from "node:test";
import type { Node } from "../contract.ts";
import { createRun } from "../engine.ts";
import {
	edgeActive,
	layoutRun,
	nodeActive,
	nodeDetail,
	nodeStatus,
	nodeStatusLine,
	shortText,
	workflowGraphSnapshot,
} from "../workflow-graph-model.ts";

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
			["implement", 0, 24, 24],
			["docs", 0, 24, 152],
			["test", 1, 336, 24],
			["pr", 2, 648, 24],
		],
	);
	assert.equal(layout.edges.length, 3);
	assert.deepEqual(layout.edges[0], { from: "implement", to: "test" });
	assert.equal(layout.viewBox, "0 0 912 440");
});

it("uses a vertical single-column layout for phone orientation", () => {
	const run = createRun({ name: "graph", nodes }, 0);
	const layout = layoutRun(run, "vertical");
	assert.equal(layout.width, 400);
	assert.equal(layout.height, 560);
	assert.ok(layout.nodes.every((item) => item.x === 80));
	const ordered = [...layout.nodes].sort((a, b) => a.y - b.y);
	assert.deepEqual(
		ordered.map((item) => item.node.id),
		["implement", "docs", "test", "pr"],
	);
	const byId = new Map(layout.nodes.map((item) => [item.node.id, item]));
	for (const edge of layout.edges) {
		assert.ok(byId.get(edge.from)!.y < byId.get(edge.to)!.y, `${edge.from} must be above ${edge.to}`);
	}
	const snapshot = workflowGraphSnapshot(run, "vertical");
	assert.deepEqual(
		snapshot.nodes.map((node) => [node.id, node.x, node.y]),
		[
			["implement", 80, 40],
			["docs", 80, 168],
			["test", 80, 296],
			["pr", 80, 424],
		],
	);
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

it("maps durable runs to retained Ordito graph snapshots", () => {
	const run = createRun({ name: "graph", nodes }, 0);
	const implement = run.states.find((state) => state.nodeId === "implement");
	const test = run.states.find((state) => state.nodeId === "test");
	assert.ok(implement !== undefined && test !== undefined);
	implement.status = "succeeded";
	test.status = "running";
	test.attempt = 2;

	const before = workflowGraphSnapshot(run);
	const edges = before.edges ?? [];
	assert.equal(before.nodes.find((node) => node.id === "implement")?.status, "succeeded");
	assert.equal(before.nodes.find((node) => node.id === "test")?.status, "running");
	assert.equal(nodeStatusLine(run, "test"), "running · attempt 2");
	assert.deepEqual(
		edges.map((edge) => [edge.from, edge.to, edge.status]),
		[
			["implement", "test", "succeeded"],
			["test", "pr", "pending"],
			["docs", "pr", "pending"],
		],
	);
	assert.equal(new Set(edges.map((edge) => edge.id)).size, edges.length);

	implement.status = "failed";
	const after = workflowGraphSnapshot(run);
	assert.deepEqual(
		after.nodes.map((node) => node.id),
		before.nodes.map((node) => node.id),
	);
	assert.deepEqual(
		(after.edges ?? []).map((edge) => edge.id),
		edges.map((edge) => edge.id),
	);
	assert.equal(after.nodes.find((node) => node.id === "implement")?.status, "failed");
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
