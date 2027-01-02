import type { GraphSnapshotInput } from "@orditojs/graph";
import type { Node, NodeState, NodeStatus, RunValue } from "./contract.ts";

export type GraphOrientation = "horizontal" | "vertical";

export interface PositionedNode {
	readonly node: Node;
	readonly state: NodeState | undefined;
	readonly level: number;
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export interface PositionedEdge {
	readonly from: string;
	readonly to: string;
}

export interface RunGraphLayout {
	readonly nodes: readonly PositionedNode[];
	readonly edges: readonly PositionedEdge[];
	readonly viewBox: string;
	readonly width: number;
	readonly height: number;
}

const NODE_WIDTH = 240;
const NODE_HEIGHT = 96;
const X_GAP = 72;
const Y_GAP = 32;
const PADDING = 24;
const MIN_WIDTH = 800;
const MIN_HEIGHT = 440;
const VERTICAL_MIN_WIDTH = 400;
const VERTICAL_MIN_HEIGHT = 560;

/** A deterministic layered layout for the current immutable graph version. */
export function layoutRun(run: RunValue, orientation: GraphOrientation = "horizontal"): RunGraphLayout {
	const nodes = run.versions.find((version) => version.version === run.currentVersion)?.nodes ?? [];
	const byId = new Map(nodes.map((node) => [node.id, node]));
	const levels = new Map<string, number>();
	const visiting = new Set<string>();

	function levelOf(id: string): number {
		const cached = levels.get(id);
		if (cached !== undefined) return cached;
		const node = byId.get(id);
		if (node === undefined) throw new Error(`Unknown workflow node: ${id}`);
		if (visiting.has(id)) throw new Error(`Workflow graph contains a cycle at ${id}`);
		visiting.add(id);
		try {
			const level = node.dependsOn.length === 0 ? 0 : Math.max(...node.dependsOn.map(levelOf)) + 1;
			levels.set(id, level);
			return level;
		} finally {
			visiting.delete(id);
		}
	}

	const rows = new Map<number, number>();
	const rowById = new Map<string, number>();
	const order = new Map(nodes.map((node, index) => [node.id, index]));
	const positioned = nodes.map((node) => {
		const level = levelOf(node.id);
		const row = rows.get(level) ?? 0;
		rows.set(level, row + 1);
		rowById.set(node.id, row);
		return { node, state: run.states.find((state) => state.nodeId === node.id), level };
	});
	const verticalOrder = new Map(
		[...positioned]
			.sort((a, b) => a.level - b.level || (order.get(a.node.id) ?? 0) - (order.get(b.node.id) ?? 0))
			.map((item, index) => [item.node.id, index] as const),
	);
	const maxLevel = positioned.reduce((maximum, item) => Math.max(maximum, item.level), 0);
	const maxRows = Math.max(0, ...rows.values());
	const contentHeight =
		positioned.length === 0 ? 0 : positioned.length * NODE_HEIGHT + (positioned.length - 1) * Y_GAP;
	const width =
		orientation === "vertical"
			? VERTICAL_MIN_WIDTH
			: Math.max(MIN_WIDTH, PADDING * 2 + (maxLevel + 1) * NODE_WIDTH + maxLevel * X_GAP);
	const height =
		orientation === "vertical"
			? Math.max(VERTICAL_MIN_HEIGHT, PADDING * 2 + contentHeight)
			: Math.max(MIN_HEIGHT, PADDING * 2 + maxRows * NODE_HEIGHT + Math.max(0, maxRows - 1) * Y_GAP);
	const verticalOffset = orientation === "vertical" ? (height - contentHeight) / 2 : PADDING;
	const laidOut = positioned.map((item) => ({
		...item,
		x: orientation === "vertical" ? (width - NODE_WIDTH) / 2 : PADDING + item.level * (NODE_WIDTH + X_GAP),
		y:
			orientation === "vertical"
				? verticalOffset + (verticalOrder.get(item.node.id) ?? 0) * (NODE_HEIGHT + Y_GAP)
				: PADDING + (rowById.get(item.node.id) ?? 0) * (NODE_HEIGHT + Y_GAP),
		width: NODE_WIDTH,
		height: NODE_HEIGHT,
	}));

	return {
		nodes: laidOut,
		edges: nodes.flatMap((node) => node.dependsOn.map((from) => ({ from, to: node.id }))),
		viewBox: `0 0 ${width} ${height}`,
		width,
		height,
	};
}

export function nodeStatus(run: RunValue, nodeId: string): NodeStatus {
	return run.states.find((state) => state.nodeId === nodeId)?.status ?? "pending";
}

export function nodeActive(run: RunValue, nodeId: string): boolean {
	const status = nodeStatus(run, nodeId);
	return status === "running" || status === "ready";
}

export function nodeStatusLine(run: RunValue, nodeId: string): string {
	const status = nodeStatus(run, nodeId);
	const attempt = run.states.find((state) => state.nodeId === nodeId)?.attempt;
	return attempt === undefined ? status : `${status} · attempt ${attempt}`;
}

export function nodeDetail(run: RunValue, nodeId: string): string {
	const state = run.states.find((candidate) => candidate.nodeId === nodeId);
	const blocker = run.blockers.findLast(
		(candidate) => candidate.nodeId === nodeId && candidate.resolvedAt === undefined,
	);
	const attempt = state?.attempt === undefined ? "not started" : `attempt ${state.attempt}`;
	return blocker === undefined ? attempt : `${attempt} · ${blocker.reason}`;
}

export function edgeActive(run: RunValue, from: string): boolean {
	return nodeStatus(run, from) === "succeeded";
}

export function shortText(value: string, maximum = 42): string {
	return value.length <= maximum ? value : `${value.slice(0, maximum - 1)}…`;
}

/**
 * Map the durable run to Ordito's retained graph model. Node ids and edge ids
 * stay stable across status updates; the React host owns the details panel.
 */
export function workflowGraphSnapshot(run: RunValue, orientation: GraphOrientation = "horizontal"): GraphSnapshotInput {
	const layout = layoutRun(run, orientation);
	const edgeOccurrences = new Map<string, number>();
	return {
		nodes: layout.nodes.map(({ node, x, y, width, height }) => ({
			id: node.id,
			x,
			y,
			width,
			height,
			label: shortText(node.title, 28),
			status: nodeStatus(run, node.id),
		})),
		edges: layout.edges.map((edge) => {
			const base = `${edge.from}->${edge.to}`;
			const occurrence = edgeOccurrences.get(base) ?? 0;
			edgeOccurrences.set(base, occurrence + 1);
			return {
				id: `${base}#${occurrence}`,
				from: edge.from,
				to: edge.to,
				status: edgeActive(run, edge.from) ? "succeeded" : "pending",
			};
		}),
	};
}
