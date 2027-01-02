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
	const byId = new Map(layout.nodes.map((item) => [item.node.id, item]));
	const nodes: GraphNode[] = layout.nodes.map(({ node, x, y, width, height }) => ({
		id: node.id,
		x,
		y,
		width,
		height,
		kicker: `${node.kind}${node.gate === "human" ? " · human" : ""}`,
		label: computed(() => shortText(currentNode(props(), node.id)?.title ?? node.title, 20)),
		lines: [
			computed(() => shortText(statusLine(props(), node.id), 28)),
			computed(() => shortText(nodeDetail(props(), node.id), 30)),
		],
		radius: 10,
		valueOffsetY: 68,
		lineHeight: 14,
		active: computed(() => nodeActive(props(), node.id)),
		class: "sdlc-workflow-node",
	}));
	const edges: GraphEdge[] = layout.edges.map((edge) => {
		const from = byId.get(edge.from);
		const to = byId.get(edge.to);
		const startX = from === undefined ? 0 : from.x + from.width;
		const startY = from === undefined ? 0 : from.y + from.height / 2;
		const endX = to === undefined ? 0 : to.x;
		const endY = to === undefined ? 0 : to.y + to.height / 2;
		const middleX = (startX + endX) / 2;
		return {
			from: edge.from,
			to: edge.to,
			path: `M${startX} ${startY} C${middleX} ${startY}, ${middleX} ${endY}, ${endX} ${endY}`,
			active: computed(() => edgeActive(props(), edge.from)),
			class: "sdlc-workflow-edge",
		};
	});

	return graphChart({
		viewBox: layout.viewBox,
		title: `Workflow ${snapshot.name} · graph ${snapshot.currentVersion}`,
		description: "Read-only SDLC workflow graph. Node status and dependencies come from the durable run.",
		ariaLabel: `SDLC workflow ${snapshot.name}, graph ${snapshot.currentVersion}`,
		nodes,
		edges,
		class: "sdlc-workflow-graph",
		style: "height:100%;min-height:360px;",
	});
}
