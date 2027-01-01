import { type GraphEdge, type GraphNode, graphChart } from "@orditojs/charts";
import { computed, type Signal, type TemplateResult } from "@orditojs/core";
import type { Node, RunValue } from "./contract.ts";
import { edgeActive, layoutRun, nodeActive, nodeDetail, nodeStatus, shortText } from "./workflow-graph-model.ts";

function currentNode(run: RunValue, nodeId: string): Node | undefined {
	return run.versions
		.find((version) => version.version === run.currentVersion)
		?.nodes.find((node) => node.id === nodeId);
}

function statusLine(run: RunValue, nodeId: string): string {
	const status = nodeStatus(run, nodeId);
	const attempt = run.states.find((state) => state.nodeId === nodeId)?.attempt;
	return attempt === undefined ? status : `${status} · attempt ${attempt}`;
}

/** The read-only Ordito view. The React host remounts this view on graph-version changes. */
export function workflowGraphView(props: Signal<RunValue>): TemplateResult {
	const snapshot = props.peek();
	const layout = layoutRun(snapshot);
	const nodes: GraphNode[] = layout.nodes.map(({ node, x, y, width, height }) => ({
		id: node.id,
		x,
		y,
		width,
		height,
		kicker: `${node.kind}${node.gate === "human" ? " · human" : ""}`,
		label: computed(() => shortText(currentNode(props(), node.id)?.title ?? node.title, 24)),
		lines: [
			computed(() => shortText(statusLine(props(), node.id), 32)),
			computed(() => shortText(nodeDetail(props(), node.id), 34)),
		],
		valueOffsetY: 58,
		lineHeight: 12,
		active: computed(() => nodeActive(props(), node.id)),
		class: "sdlc-workflow-node",
	}));
	const edges: GraphEdge[] = layout.edges.map((edge) => ({
		from: edge.from,
		to: edge.to,
		active: computed(() => edgeActive(props(), edge.from)),
		class: "sdlc-workflow-edge",
	}));

	return graphChart({
		viewBox: layout.viewBox,
		title: `Workflow ${snapshot.name} · graph ${snapshot.currentVersion}`,
		description: "Read-only SDLC workflow graph. Node status and dependencies come from the durable run.",
		ariaLabel: `SDLC workflow ${snapshot.name}, graph ${snapshot.currentVersion}`,
		nodes,
		edges,
		class: "sdlc-workflow-graph",
	});
}
