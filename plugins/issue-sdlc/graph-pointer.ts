import type { GraphPoint, GraphSvgTemplate, GraphViewport } from "@orditojs/graph";

type ClientPoint = { readonly clientX: number; readonly clientY: number };
type Drag = { readonly id: number; last: ClientPoint };
type Pinch = {
	readonly ids: readonly [number, number];
	readonly distance: number;
	readonly midpoint: GraphPoint;
	readonly viewport: GraphViewport;
};

const ZOOM_STEP = 1.2;

function clientToSvg(svg: SVGSVGElement, point: ClientPoint): GraphPoint {
	const ctm = svg.getScreenCTM();
	if (ctm !== null && typeof svg.createSVGPoint === "function") {
		try {
			const local = svg.createSVGPoint();
			local.x = point.clientX;
			local.y = point.clientY;
			const transformed = local.matrixTransform(ctm.inverse());
			if (Number.isFinite(transformed.x) && Number.isFinite(transformed.y)) {
				return { x: transformed.x, y: transformed.y };
			}
		} catch {
			// Fall back to the CSS rectangle for hosts without a usable CTM.
		}
	}
	const rect = svg.getBoundingClientRect();
	const viewBox = svg.viewBox.baseVal;
	const scaleX = rect.width > 0 ? viewBox.width / rect.width : 1;
	const scaleY = rect.height > 0 ? viewBox.height / rect.height : 1;
	return {
		x: viewBox.x + (point.clientX - rect.left) * scaleX,
		y: viewBox.y + (point.clientY - rect.top) * scaleY,
	};
}

function midpointOf(a: GraphPoint, b: GraphPoint): GraphPoint {
	return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function distanceBetween(a: GraphPoint, b: GraphPoint): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

function isNodeTarget(svg: SVGSVGElement, target: EventTarget | null): boolean {
	if (!(target instanceof Element)) return false;
	const node = target.closest("[data-node-id]");
	return node !== null && svg.contains(node);
}

/**
 * Vertical phone graphs need touch dragging and pinch zoom, which the Ordito
 * SVG layer does not provide. Keep its keyboard layer, but own pointer and
 * wheel gestures here so a second finger cannot be mistaken for a node click.
 */
export function attachGraphPointerInteraction(template: GraphSvgTemplate): void {
	const svg = template.svg;
	const graph = template.graph;
	const active = new Map<number, ClientPoint>();
	let drag: Drag | null = null;
	let pinch: Pinch | null = null;
	let disposed = false;

	const point = (event: ClientPoint): ClientPoint => ({ clientX: event.clientX, clientY: event.clientY });
	const capture = (id: number) => {
		try {
			svg.setPointerCapture(id);
		} catch {
			// Synthetic events and hosts without an active pointer cannot capture.
		}
	};
	const release = (id: number) => {
		try {
			svg.releasePointerCapture(id);
		} catch {
			// The pointer may already have been released by the browser.
		}
	};
	const clearDrag = () => {
		if (drag !== null) release(drag.id);
		drag = null;
	};
	const startPinch = () => {
		const entries = [...active.entries()];
		if (entries.length < 2) return;
		const first = entries[0]!;
		const second = entries[1]!;
		clearDrag();
		const a = clientToSvg(svg, first[1]);
		const b = clientToSvg(svg, second[1]);
		const initialDistance = distanceBetween(a, b);
		if (initialDistance <= 0) return;
		pinch = {
			ids: [first[0], second[0]],
			distance: initialDistance,
			midpoint: midpointOf(a, b),
			viewport: { ...graph.viewport.peek() },
		};
		capture(first[0]);
		capture(second[0]);
	};

	const onPointerDown = (event: PointerEvent) => {
		if (disposed || (event.pointerType === "mouse" && event.button !== 0)) return;
		active.set(event.pointerId, point(event));
		if (pinch !== null) {
			capture(event.pointerId);
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if (active.size >= 2) {
			startPinch();
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if (!isNodeTarget(svg, event.target)) {
			drag = { id: event.pointerId, last: point(event) };
			capture(event.pointerId);
			graph.hover(null);
			event.preventDefault();
			event.stopPropagation();
		}
	};

	const onPointerMove = (event: PointerEvent) => {
		if (disposed || !active.has(event.pointerId)) return;
		const current = point(event);
		active.set(event.pointerId, current);
		if (pinch !== null) {
			const [firstId, secondId] = pinch.ids;
			const first = active.get(firstId);
			const second = active.get(secondId);
			if (first !== undefined && second !== undefined) {
				const a = clientToSvg(svg, first);
				const b = clientToSvg(svg, second);
				const currentDistance = distanceBetween(a, b);
				if (currentDistance > 0) {
					const currentMidpoint = midpointOf(a, b);
					const scale = pinch.viewport.scale * (currentDistance / pinch.distance);
					const worldX = (pinch.midpoint.x - pinch.viewport.x) / pinch.viewport.scale;
					const worldY = (pinch.midpoint.y - pinch.viewport.y) / pinch.viewport.scale;
					graph.viewport.set({
						x: currentMidpoint.x - worldX * scale,
						y: currentMidpoint.y - worldY * scale,
						scale,
					});
				}
			}
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if (drag?.id === event.pointerId) {
			const currentSvg = clientToSvg(svg, current);
			const previousSvg = clientToSvg(svg, drag.last);
			const dx = currentSvg.x - previousSvg.x;
			const dy = currentSvg.y - previousSvg.y;
			drag.last = current;
			if (dx !== 0 || dy !== 0) {
				graph.pan(dx, dy);
				event.preventDefault();
				event.stopPropagation();
			}
		}
	};

	const finish = (event: PointerEvent) => {
		if (disposed) return;
		const wasPinch = pinch !== null;
		active.delete(event.pointerId);
		release(event.pointerId);
		if (wasPinch) {
			const ids = pinch!.ids;
			pinch = null;
			const remaining = [...active.entries()].filter(([id]) => ids.includes(id));
			const next = remaining[0];
			if (next !== undefined) {
				drag = { id: next[0], last: next[1] };
				capture(next[0]);
			} else {
				drag = null;
			}
			event.preventDefault();
			event.stopPropagation();
			return;
		}
		if (drag?.id === event.pointerId) {
			drag = null;
			event.preventDefault();
			event.stopPropagation();
		}
	};

	const onLostPointerCapture = (event: PointerEvent) => {
		if (drag?.id === event.pointerId) drag = null;
	};
	const onWheel = (event: WheelEvent) => {
		if (disposed || event.deltaY === 0) return;
		const anchor = clientToSvg(svg, point(event));
		graph.zoom(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, anchor);
		event.preventDefault();
	};

	svg.addEventListener("pointerdown", onPointerDown, { capture: true });
	svg.addEventListener("pointermove", onPointerMove, { capture: true });
	svg.addEventListener("pointerup", finish, { capture: true });
	svg.addEventListener("pointercancel", finish, { capture: true });
	svg.addEventListener("lostpointercapture", onLostPointerCapture, { capture: true });
	svg.addEventListener("wheel", onWheel, { passive: false });
	svg.style.touchAction = "none";
	svg.setAttribute("data-graph-pan-zoom", "true");

	const detach = () => {
		if (disposed) return;
		disposed = true;
		for (const id of active.keys()) release(id);
		active.clear();
		drag = null;
		pinch = null;
		svg.removeEventListener("pointerdown", onPointerDown, { capture: true });
		svg.removeEventListener("pointermove", onPointerMove, { capture: true });
		svg.removeEventListener("pointerup", finish, { capture: true });
		svg.removeEventListener("pointercancel", finish, { capture: true });
		svg.removeEventListener("lostpointercapture", onLostPointerCapture, { capture: true });
		svg.removeEventListener("wheel", onWheel);
	};
	const dispose = template.dispose.bind(template);
	template.dispose = () => {
		detach();
		dispose();
	};
}
