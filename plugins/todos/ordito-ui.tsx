// Small ordito primitives shared by the tracker views. They keep native semantics (buttons, inputs, checkboxes and
// progress elements) while using ordito's fine-grained bindings for every value that can change.

import type { Context } from "@earendil-works/pi-roam/v1";
import type { Action, Result } from "@earendil-works/pi-roam/v1/web";
import { computed, effect, html, type Signal, signal, type TemplateResult } from "@orditojs/core";
import { button } from "@orditojs/ui-components";

/** A signal or computed value, structurally (the same contract ordito's html runtime uses). */
export type Reactive<T> = { (): T; peek(): T };

export type Styles = Readonly<Record<string, string>>;

export function read<T>(value: T | Reactive<T>): T {
	return typeof value === "function" ? (value as Reactive<T>).peek() : value;
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

type RawButtonOptions = {
	readonly children?: unknown;
	readonly class?: string | Reactive<string>;
	readonly variant?: ButtonVariant | Reactive<ButtonVariant>;
	readonly disabled?: boolean | Reactive<boolean>;
	readonly type?: "button" | "submit" | "reset";
	readonly onclick?: (event: MouseEvent) => void;
	readonly ariaLabel?: string | Reactive<string>;
	readonly title?: string | Reactive<string>;
	/** Static data attributes, including the empty `data-icon-button` marker used by the board tests. */
	readonly data?: Readonly<Record<string, string>>;
};

/** A native button with ordito's semantic classes and reactive disabled/label attributes. */
export function rawButton(options: RawButtonOptions = {}): TemplateResult {
	const {
		children = "",
		class: className = "",
		variant = "secondary",
		disabled = false,
		type = "button",
		onclick,
		ariaLabel,
		title,
		data = {},
	} = options;
	const variantClass = typeof variant === "function" ? computed(() => `oc-btn--${variant()}`) : `oc-btn--${variant}`;
	const classes = computed(() => {
		const variantName = typeof variantClass === "function" ? variantClass() : variantClass;
		const extra = typeof className === "function" ? className() : className;
		return `oc-btn ${variantName} ${extra}`;
	});
	const disabledAttribute =
		typeof disabled === "function"
			? computed(() => (disabled() ? "true" : undefined))
			: disabled
				? "true"
				: undefined;
	const ariaDisabled =
		typeof disabled === "function"
			? computed(() => (disabled() ? "true" : undefined))
			: disabled
				? "true"
				: undefined;
	const setData = (element: Element | null): void => {
		if (element === null) return;
		for (const [key, value] of Object.entries(data)) element.setAttribute(`data-${key}`, value);
	};
	return html`<button
		class=${classes}
		type=${type}
		disabled=${disabledAttribute}
		aria-disabled=${ariaDisabled}
		aria-label=${ariaLabel}
		title=${title}
		ref=${setData}
		onclick=${
			onclick === undefined
				? undefined
				: (event: MouseEvent) => {
						if (!read(disabled)) onclick(event);
					}
		}
	>${children}</button>`;
}

/** The component kit's button for a static control; reactive controls use rawButton above. */
export function kitButton({
	children,
	class: className,
	variant = "secondary",
	onclick,
	type = "button",
}: {
	readonly children?: unknown;
	readonly class?: string;
	readonly variant?: ButtonVariant;
	readonly onclick?: (event: MouseEvent) => void;
	readonly type?: "button" | "submit" | "reset";
}): TemplateResult {
	return button({ children, class: className, variant, onclick, type });
}

/** A native checkbox whose property, rather than just its attribute, follows the reactive value. */
export function checkboxTemplate({
	checked,
	disabled,
	label,
	onChange,
}: {
	readonly checked: Reactive<boolean>;
	readonly disabled: Reactive<boolean>;
	readonly label: Reactive<string>;
	readonly onChange: (checked: boolean) => void;
}): TemplateResult {
	let input: HTMLInputElement | null = null;
	const disabledAttribute = computed(() => (disabled() ? "true" : undefined));
	return html`<span class="oc-field--checkbox"><input
		type="checkbox"
		class="oc-field__input"
		aria-label=${label}
		disabled=${disabledAttribute}
		ref=${(element: Element | null) => {
			input = element as HTMLInputElement | null;
			if (input === null) return;
			const sync = effect(() => {
				if (input !== null) input.checked = checked();
			});
			return () => {
				sync.dispose();
				if (input === element) input = null;
			};
		}}
		onchange=${() => {
			if (input !== null) onChange(input.checked);
		}}
	/></span>`;
}

/** A native progress element, with the same done/total values as the old meter. */
export function progressTemplate(done: Reactive<number>, total: Reactive<number>): TemplateResult {
	return html`<progress
		class="todos-progress-bar"
		max=${computed(() => Math.max(total(), 1))}
		value=${done}
	></progress>`;
}

type Settled<T> = Exclude<Result<T>, { readonly kind: "busy" }>;

/** Ordito-facing action state and the Pi Roam action calls, with pending/error as signals. */
export type ActionBridge = {
	readonly pending: Signal<boolean>;
	readonly error: Signal<string | undefined>;
	run<T>(call: (context: Context) => T | Promise<T>): Promise<Result<T>>;
	overlap<T>(call: (context: Context) => T | Promise<T>): Promise<Settled<T>>;
};

/** Adapt Pi Roam's action object without losing its single-write/overlap semantics. */
export function createActionBridge(action: Pick<Action, "run" | "overlap">): ActionBridge {
	const pending = signal<boolean>(false);
	const error = signal<string | undefined>(undefined);
	let running = 0;
	const begin = (): void => {
		running += 1;
		pending.set(true);
		error.set(undefined);
	};
	const end = (): void => {
		running = Math.max(0, running - 1);
		if (running === 0) pending.set(false);
	};
	async function run<T>(call: (context: Context) => T | Promise<T>): Promise<Result<T>> {
		begin();
		try {
			const result = await action.run(call);
			if (result.kind === "failed") error.set(result.error);
			return result;
		} finally {
			end();
		}
	}
	async function overlap<T>(call: (context: Context) => T | Promise<T>): Promise<Settled<T>> {
		begin();
		try {
			const result = await action.overlap(call);
			if (result.kind === "failed") error.set(result.error);
			return result;
		} finally {
			end();
		}
	}
	return { pending, error, run, overlap };
}
