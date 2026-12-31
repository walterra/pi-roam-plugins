// The options of a decision as ordito buttons, and a field for a person's own words. The same template is used by the
// board and by the request form; the React component here is only Pi Roam's host for that ordito island.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { computed, html, keyed, type Signal, signal, type TemplateResult } from "@orditojs/core";
import { messages } from "./messages.ts";
import type { DecisionOption } from "./model.ts";
import { OrditoIsland, type Translate } from "./ordito-island.tsx";
import { type Reactive, rawButton, type Styles } from "./ordito-ui.tsx";
import styles from "./tracker-view.module.css";

export type Choosable = {
	readonly options: readonly DecisionOption[];
	readonly recommendation?: string | undefined;
	readonly default?: string | undefined;
};

export type DecisionChoiceProps = {
	readonly decision: Choosable;
	readonly disabled: boolean;
	readonly pending: boolean;
	/** Records the choice: an option's key, or the person's words. */
	readonly onChoose: (chosen: string) => Promise<boolean>;
};

type IslandProps = DecisionChoiceProps & {
	readonly t: Translate;
	readonly styles: Styles;
};

/** The ordito template, shared with the board's decision cards. */
export function decisionChoiceTemplate({
	decision,
	disabled,
	pending,
	onChoose,
	t,
	styles: classNames,
}: {
	readonly decision: Reactive<Choosable>;
	readonly disabled: Reactive<boolean>;
	readonly pending: Reactive<boolean>;
	readonly onChoose: (chosen: string) => Promise<boolean>;
	readonly t: Translate;
	readonly styles: Styles;
}): TemplateResult {
	const custom = signal("");
	const options = computed(() => [...decision().options]);
	const optionRows = keyed(options, { key: (option) => option.key }, (option) => {
		const current = computed(() => decision().options.find((candidate) => candidate.key === option.key) ?? option);
		const label = computed(() => {
			const value = current();
			const recommended = value.key === decision().recommendation ? ` (${t("recommended")})` : "";
			const byDefault = value.key === decision().default ? ` (${t("defaultOption")})` : "";
			return `${value.key}: ${value.label}${recommended}${byDefault}`;
		});
		return rawButton({
			class: classNames.option,
			variant: computed(() => (current().key === decision().recommendation ? "primary" : "secondary")),
			disabled: computed(() => disabled() || pending()),
			data: { "tracker-option": option.key },
			onclick: () => {
				void onChoose(option.key);
			},
			children: label,
		});
	});
	const placeholder = computed(() => t("customAnswer"));
	const answerDisabled = computed(() => custom().trim() === "" || pending());
	return html`<div class=${classNames.choice}>
		<div class=${classNames.options}>${optionRows}</div>
		${computed(() =>
			disabled()
				? ""
				: html`<form
						class=${classNames.answer}
						onsubmit=${(event: Event) => {
							event.preventDefault();
							const chosen = custom.peek().trim();
							if (chosen === "") return;
							void onChoose(chosen).then((answered) => {
								if (answered) custom.set("");
							});
						}}
					>
						<input
							aria-label=${placeholder}
							class=${`oc-field__input ${classNames.grow}`}
							placeholder=${placeholder}
							value=${custom}
						/>
						${rawButton({
							type: "submit",
							disabled: answerDisabled,
							children: computed(() => t("answer")),
						})}
					</form>`,
		)}`;
}

function decisionChoiceIsland(props: Signal<IslandProps>): TemplateResult {
	return decisionChoiceTemplate({
		decision: computed(() => props().decision),
		disabled: computed(() => props().disabled),
		pending: computed(() => props().pending),
		onChoose: (chosen) => props().onChoose(chosen),
		t: (key, ...args) => props().t(key, ...args),
		styles: props().styles,
	});
}

/** Pi Roam host for the shared ordito decision choice. */
export function DecisionChoice(props: DecisionChoiceProps) {
	const { t } = useMessages(messages);
	return <OrditoIsland props={{ ...props, t: t as unknown as Translate, styles }} view={decisionChoiceIsland} />;
}
