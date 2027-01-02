// Pi Roam's facets are React components, but the tracker's UI is an ordito island. This small host bridge keeps the
// two lifecycles separate: React owns the facet and its held references; ordito owns the DOM, signals and listeners.
// The island API is ordito's own React interop seam (defineIsland/mountIslands), not a second React renderer.

import type { Action } from "@earendil-works/pi-roam/v1/web";
import { defineIsland, mount, mountIslands, type Signal, signal, type TemplateResult } from "@orditojs/core";
import "@orditojs/ui-components/styles.css";
import { useEffect, useRef, useState } from "react";
import { type ActionBridge, createActionBridge } from "./ordito-ui.tsx";

/** The translator passed from Pi Roam's host into an ordito template. */
export type Translate = (key: string, ...args: unknown[]) => string;

/** Keep one ordito action bridge while Pi Roam's current visit supplies each call. */
export function useOrditoAction(action: Action): ActionBridge {
	const currentAction = useRef(action);
	currentAction.current = action;
	const [bridge] = useState(() =>
		createActionBridge({
			run: (call) => currentAction.current.run(call),
			overlap: (call) => currentAction.current.overlap(call),
		}),
	);
	return bridge;
}

/**
 * Mount an ordito view into a React host element. `props` is mirrored into one signal; templates read it through
 * computed bindings, so a host update does not remount the island or recreate its DOM. The view is created once.
 */
export function OrditoIsland<P>({
	props,
	view,
}: {
	readonly props: P;
	readonly view: (props: Signal<P>) => TemplateResult;
}) {
	const host = useRef<HTMLDivElement>(null);
	const [source] = useState(() => signal(props));
	const currentView = useRef(view);
	currentView.current = view;

	useEffect(() => {
		source.set(props);
	}, [props, source]);

	useEffect(() => {
		const element = host.current;
		if (element === null) return;
		const island = defineIsland((target) => mount(currentView.current(source), target), "walterra.todos");
		const mounted = mountIslands(element, { islands: [island] });
		return () => {
			mounted.dispose();
			// mount() deliberately leaves DOM nodes behind on disposal. The host owns the marker element, so remove
			// those nodes before React (or StrictMode) mounts the island again.
			element.replaceChildren();
		};
	}, [source]);

	return <div ref={host} data-ordito-island="walterra.todos" />;
}
