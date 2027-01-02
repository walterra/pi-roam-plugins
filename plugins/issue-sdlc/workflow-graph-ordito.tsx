import { computed, type Signal } from "@orditojs/core";
import { type GraphSvgTemplate, graphSvg } from "@orditojs/graph";
import type { RunValue } from "./contract.ts";
import { attachGraphPointerInteraction } from "./graph-pointer.ts";
import { type GraphOrientation, layoutRun, workflowGraphSnapshot } from "./workflow-graph-model.ts";

const MAX_VIEW_WIDTH = 1280;
const MAX_VIEW_HEIGHT = 560;

/**
 * The interactive Ordito view. The graph model is reconciled by stable ids on
 * ordinary run updates; only a graph-version change remounts the SVG so its
 * viewport can be recalculated for the new layout.
 */
export function workflowGraphView(
	props: Signal<RunValue>,
	orientation: GraphOrientation = "horizontal",
): GraphSvgTemplate {
	const layout = layoutRun(props.peek(), orientation);
	const fits = layout.width <= MAX_VIEW_WIDTH && layout.height <= MAX_VIEW_HEIGHT;
	const viewWidth = fits ? layout.width : Math.min(layout.width, MAX_VIEW_WIDTH);
	const viewHeight = fits ? layout.height : Math.min(layout.height, MAX_VIEW_HEIGHT);
	const width = orientation === "vertical" ? viewWidth : fits ? Math.max(layout.width, MAX_VIEW_WIDTH) : viewWidth;
	const height =
		orientation === "vertical" ? viewHeight : fits ? Math.max(layout.height, MAX_VIEW_HEIGHT) : viewHeight;

	const template = graphSvg(
		computed(() => workflowGraphSnapshot(props(), orientation)),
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
			responsive: true,
			panZoom: orientation !== "vertical",
			keyboard: true,
			windowing: { overscan: 100 },
			class: "sdlc-workflow-graph",
		},
	);
	// Ordito's responsive mode scales the width; the run panel owns a definite
	// height too, so fill both dimensions instead of introducing a fixed canvas
	// or a nested horizontal scrollbar. The viewBox and viewport still provide
	// pan/zoom and visible-node windowing for large graphs.
	template.svg.style.width = "100%";
	template.svg.style.height = "100%";
	if (orientation === "vertical") attachGraphPointerInteraction(template);
	return template;
}
