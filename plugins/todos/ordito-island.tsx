// Pi Roam's facets are React components, while the tracker's visible UI is an ordito template. The first-party
// `OrditoView` adapter owns the React/ordito lifecycle; Pi Roam still owns held references, permissions and actions.

import type { Action } from "@earendil-works/pi-roam/v1/web";
import { type Signal, signal, type TemplateResult } from "@orditojs/core";
import { OrditoView } from "@orditojs/react-adapter";
import "@orditojs/ui-components/styles.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { type ActionBridge, createActionBridge } from "./ordito-ui.tsx";

/** The translator passed from Pi Roam's host into an ordito template. */
export type Translate = (key: string, ...args: unknown[]) => string;

/**
 * Pi Roam's semantic tokens, mapped to the component kit's variables. Keep these as `var()` references: light/dark
 * changes then update the existing template through CSS instead of requiring a theme-key remount.
 */
export const piRoamCssVariables = {
	"--oc-color-bg": "var(--semantic-color-background-canvas)",
	"--oc-color-surface": "var(--semantic-color-background-fill-secondary)",
	"--oc-color-text": "var(--semantic-color-text-primary)",
	"--oc-color-text-muted": "var(--semantic-color-text-secondary)",
	"--oc-color-border": "var(--semantic-color-border-primary)",
	"--oc-color-focus": "var(--semantic-color-focus-ring)",
	"--oc-color-primary": "var(--semantic-color-background-fill-primary)",
	"--oc-color-primary-hover": "var(--semantic-color-background-fill-primary-hover)",
	"--oc-color-primary-text": "var(--semantic-color-text-on-primary-fill)",
	"--oc-color-danger": "var(--semantic-color-background-fill-primary-negative)",
	"--oc-color-success": "var(--semantic-color-background-fill-primary-positive)",
	"--oc-color-warning": "var(--semantic-color-background-fill-primary-warning)",
	"--oc-color-info": "var(--semantic-color-background-fill-primary-information)",
	"--oc-radius": "var(--semantic-dimension-radius-medium)",
	"--oc-radius-sm": "var(--semantic-dimension-radius-small)",
	"--oc-radius-full": "var(--semantic-dimension-radius-full)",
	"--oc-font-family": "var(--semantic-font-family-ui)",
	"--oc-font-size-sm": "var(--semantic-typography-ui-secondary-font-size)",
	"--oc-font-size-base": "var(--semantic-typography-ui-primary-font-size)",
	"--oc-font-size-lg": "var(--semantic-typography-ui-lead-font-size)",
	"--oc-shadow": "var(--semantic-shadow-popup)",
	"--oc-shadow-lg": "var(--semantic-shadow-popup)",
	"--oc-overlay-bg": "var(--semantic-color-background-backdrop)",
	"--oc-transition": "var(--semantic-transition-feedback)",
} as const;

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
 * Mount an ordito view with the first-party React adapter. The render factory stays stable while Pi Roam props
 * change, so `OrditoView` does not remount the template or lose an open form's state. `themeKey` is available for
 * views that bake theme values into their template; these views use the semantic `var()` map above instead.
 */
export function OrditoIsland<P>({
	props,
	view,
	themeKey,
}: {
	readonly props: P;
	readonly view: (props: Signal<P>) => TemplateResult;
	readonly themeKey?: unknown;
}) {
	const [source] = useState(() => signal(props));
	useEffect(() => {
		source.set(props);
	}, [props, source]);
	const render = useCallback(() => view(source), [view, source]);
	return (
		<OrditoView render={render} cssVariables={piRoamCssVariables} themeKey={themeKey} className="todos-ordito-view" />
	);
}
