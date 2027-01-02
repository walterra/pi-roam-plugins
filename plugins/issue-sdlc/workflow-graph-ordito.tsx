import { computed, type Signal } from "@orditojs/core";
import { type GraphSvgTemplate, graphSvg } from "@orditojs/graph";
import type { RunValue } from "./contract.ts";
import { layoutRun, workflowGraphSnapshot } from "./workflow-graph-model.ts";

const MAX_VIEW_WIDTH = 1280;
const MAX_VIEW_HEIGHT = 560;

/**
 * The interactive Ordito view. The graph model is reconciled by stable ids on
 * ordinary run updates; only a graph-version change remounts the SVG so its
 * viewport can be recalculated for the new layout.
 */
export function workflowGraphView(props: Signal<RunValue>): GraphSvgTemplate {
	const layout = layoutRun(props.peek());
	const fits = layout.width <= MAX_VIEW_WIDTH && layout.height <= MAX_VIEW_HEIGHT;
	const viewWidth = fits ? layout.width : Math.min(layout.width, MAX_VIEW_WIDTH);
	const viewHeight = fits ? layout.height : Math.min(layout.height, MAX_VIEW_HEIGHT);
	const width = fits ? Math.max(layout.width, MAX_VIEW_WIDTH) : viewWidth;
	const height = fits ? Math.max(layout.height, MAX_VIEW_HEIGHT) : viewHeight;

	return graphSvg(
		computed(() => workflowGraphSnapshot(props())),
		{
			mode: "interactive",
			title: computed(() => `Workflow ${props().name} · graph ${props().currentVersion}`),
			description:
				"Interactive SDLC workflow graph. Select a node to inspect durable status, attempts, blockers, and dependencies. Pan and zoom without changing the workflow.",
			instructions:
				"Tab to a node, Enter or Space to select, arrow keys to move, Shift+arrow keys to pan, + or - to zoom, and 0 to reset.",
			viewBox: `0 0 ${viewWidth} ${viewHeight}`,
			width,
			height,
			responsive: false,
			windowing: { overscan: 100 },
			class: "sdlc-workflow-graph",
		},
	);
}
