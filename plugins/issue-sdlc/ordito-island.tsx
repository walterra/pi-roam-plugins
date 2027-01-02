// Pi Roam owns the React facet and its held run value. Ordito owns the SVG,
// signals, and listeners inside this small host bridge.
import { defineIsland, mount, mountIslands, type Signal, signal, type TemplateResult } from "@orditojs/core";
import { useEffect, useId, useRef, useState } from "react";

/**
 * Mount one Ordito view without remounting it for ordinary run updates.
 * `revision` deliberately remounts only when the graph version changes.
 */
export function OrditoIsland<P>({
	props,
	view,
	revision,
}: {
	readonly props: P;
	readonly view: (props: Signal<P>) => TemplateResult;
	readonly revision?: string | number | undefined;
}) {
	const host = useRef<HTMLDivElement>(null);
	const [source] = useState(() => signal(props));
	const currentView = useRef(view);
	currentView.current = view;
	const islandId = `walterra.sdlc-${useId().replace(/[^a-zA-Z0-9_-]/g, "-")}`;

	useEffect(() => {
		source.set(props);
	}, [props, source]);

	useEffect(() => {
		const element = host.current;
		if (element === null) return;
		element.setAttribute("data-sdlc-graph-revision", String(revision ?? "initial"));
		const island = defineIsland((target) => mount(currentView.current(source), target), islandId);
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
