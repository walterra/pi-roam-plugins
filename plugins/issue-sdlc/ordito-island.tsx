// Pi Roam owns the React facet and its held run value. Ordito owns the SVG,
// signals, and listeners inside this small host bridge.
import { defineIsland, mount, mountIslands, type Signal, signal, type TemplateResult } from "@orditojs/core";
import { useEffect, useId, useRef, useState } from "react";

/**
 * Mount one Ordito view without remounting it for ordinary run updates.
 * `revision` deliberately remounts only when the graph version changes.
 */
export function OrditoIsland<P, V extends TemplateResult>({
	props,
	view,
	revision,
	onMount,
}: {
	readonly props: P;
	readonly view: (props: Signal<P>) => V;
	readonly revision?: string | number | undefined;
	readonly onMount?: (view: V) => (() => void) | undefined;
}) {
	const host = useRef<HTMLDivElement>(null);
	const [source] = useState(() => signal(props));
	const currentView = useRef(view);
	currentView.current = view;
	const mountCallback = useRef(onMount);
	mountCallback.current = onMount;
	const islandId = `walterra.sdlc-${useId().replace(/[^a-zA-Z0-9_-]/g, "-")}`;

	useEffect(() => {
		source.set(props);
	}, [props, source]);

	// Ordito's keyed lists move surviving nodes during reconciliation. Chrome
	// blurs a focused SVG node when it is reinserted, so retain its id and
	// restore focus after the mutation. Outside pointer/focus changes cancel
	// the guard; a culled node is left to Ordito's own focus fallback.
	useEffect(() => {
		const element = host.current;
		if (element === null || typeof MutationObserver === "undefined") return;
		let focusedId: string | null = null;
		const nodeFor = (target: EventTarget | null): Element | null => {
			if (!(target instanceof Element)) return null;
			const node = target.closest("[data-node-id]");
			return node !== null && element.contains(node) ? node : null;
		};
		const findFocused = (): Element | null => {
			if (focusedId === null) return null;
			return (
				Array.from(element.querySelectorAll("[data-node-id]")).find(
					(node) => node.getAttribute("data-node-id") === focusedId,
				) ?? null
			);
		};
		const onFocusIn = (event: FocusEvent) => {
			const node = nodeFor(event.target);
			if (node !== null) {
				focusedId = node.getAttribute("data-node-id");
				return;
			}
			if (event.target instanceof Element && event.target.tagName.toLowerCase() === "svg") focusedId = null;
		};
		const onFocusOut = (event: FocusEvent) => {
			if (nodeFor(event.target) === null) return;
			const next = event.relatedTarget;
			if (next instanceof Node && next !== document.body && !element.contains(next)) {
				focusedId = null;
				return;
			}
			queueMicrotask(() => {
				const active = document.activeElement;
				if (active instanceof Node && active !== document.body && !element.contains(active)) focusedId = null;
			});
		};
		const onPointerDown = (event: PointerEvent) => {
			if (event.target instanceof Node && !element.contains(event.target)) focusedId = null;
		};
		const observer = new MutationObserver(() => {
			const target = findFocused();
			if (target === null || document.activeElement === target) return;
			(target as SVGElement & { focus?: () => void }).focus?.();
		});
		element.addEventListener("focusin", onFocusIn);
		element.addEventListener("focusout", onFocusOut);
		document.addEventListener("pointerdown", onPointerDown, true);
		observer.observe(element, { childList: true, subtree: true });
		return () => {
			observer.disconnect();
			element.removeEventListener("focusin", onFocusIn);
			element.removeEventListener("focusout", onFocusOut);
			document.removeEventListener("pointerdown", onPointerDown, true);
		};
	}, []);

	useEffect(() => {
		const element = host.current;
		if (element === null) return;
		element.setAttribute("data-sdlc-graph-revision", String(revision ?? "initial"));
		const island = defineIsland((target) => {
			const result = currentView.current(source);
			const cleanup = mountCallback.current?.(result);
			try {
				const dispose = mount(result, target);
				return () => {
					cleanup?.();
					dispose();
				};
			} catch (error) {
				cleanup?.();
				throw error;
			}
		}, islandId);
		const mounted = mountIslands(element, { islands: [island] });
		return () => {
			mounted.dispose();
			// mount() leaves its nodes behind on disposal. The host owns the
			// marker element, so remove them before React remounts the island.
			element.replaceChildren();
		};
	}, [source, islandId, revision]);

	return (
		<div
			ref={host}
			data-ordito-island={islandId}
			data-sdlc-graph-host=""
			data-sdlc-workflow-graph=""
			style={{ height: "100%", minWidth: 0, width: "100%" }}
		/>
	);
}
