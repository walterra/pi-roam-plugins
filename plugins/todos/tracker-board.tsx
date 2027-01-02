// The tracker board is an ordito view: one signal mirrors the held tracker value supplied by Pi Roam, computed values
// derive the checklist and decisions, and keyed templates keep each row's form and focus alive. Pi Roam's held
// reference and action object remain the authority for permissions and server writes.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ThingViewProps } from "@earendil-works/pi-roam/v1/web";
import { computed, html, keyed, type Signal, signal, type TemplateResult } from "@orditojs/core";
import { ArrowPathIcon, ChevronRightIcon, PencilSquareIcon, TrashIcon } from "@orditojs/icons/heroicons";
import type { TrackerKind } from "./contract.ts";
import { decisionChoiceTemplate } from "./decision-choice.tsx";
import type { Translate } from "./ordito-island.tsx";
import {
	type ActionBridge,
	checkboxTemplate,
	kitButton,
	progressTemplate,
	type Reactive,
	rawButton,
	type Styles,
} from "./ordito-ui.tsx";
import { blockingDecisions, orderedItems, progress } from "./rules.ts";

export const TRACKER_READ = ["tracker"] as const;

type Props = ThingViewProps<typeof TrackerKind, typeof TRACKER_READ>;
export type TrackerHeld = Props["held"];
export type TrackerWrite = NonNullable<Props["held"]["can"]["write"]>;

export type BoardProps = {
	readonly held: TrackerHeld;
	readonly write: TrackerWrite | undefined;
	readonly session: SessionId;
	readonly title?: string | undefined;
	readonly action: ActionBridge;
	readonly t: Translate;
	readonly styles: Styles;
};

type EditingMode = "drop" | "note" | "child";

/** The board over a held tracker. The host supplies a fresh props object when Pi Roam's value changes. */
export function trackerBoardView(props: Signal<BoardProps>): TemplateResult {
	const tracker = computed(() => props().held.data.tracker);
	const summary = computed(() => progress(tracker()));
	const done = computed(() => summary().done);
	const total = computed(() => summary().total);
	const waiting = computed(() => tracker().decisions.filter((decision) => decision.status === "pending"));
	const unconfirmed = computed(() =>
		tracker().decisions.filter((decision) => decision.status === "decided" && decision.decidedBy !== "user"),
	);
	const items = computed(() => orderedItems(tracker()));
	const t = (key: string, ...args: unknown[]): string => props().t(key, ...args);
	const classNames = props().styles;
	const addText = signal("");

	const add = async (): Promise<void> => {
		const text = addText.peek().trim();
		const write = props().write;
		if (text === "" || write === undefined) return;
		const result = await props().action.run((ctx) => write.add({ text }, ctx));
		if (result.kind === "done") addText.set("");
	};
	const canWrite = computed(() => props().write !== undefined);
	const hasWaiting = computed(() => waiting().length > 0);
	const hasUnconfirmed = computed(() => unconfirmed().length > 0);
	const isEmpty = computed(() => items().length === 0);
	const addRow = computed(() => {
		if (!canWrite()) return "";
		return html`<form
			class=${classNames.form}
			onsubmit=${(event: Event) => {
				event.preventDefault();
				void add();
			}}
		>
			<input
				aria-label=${computed(() => t("addPlaceholder"))}
				class=${`oc-field__input ${classNames.grow}`}
				data-tracker-add=""
				placeholder=${computed(() => t("addPlaceholder"))}
				value=${addText}
			/>
			${rawButton({
				type: "submit",
				disabled: computed(() => addText().trim() === "" || props().action.pending()),
				children: computed(() => t("add")),
			})}
		</form>`;
	});
	const waitingSection = computed(() => {
		if (!hasWaiting()) return "";
		return html`<section class=${classNames.decisions} data-tracker-decisions="">
			<span>${computed(() => t("decisions"))}</span>
			${keyed(waiting, { key: (decision) => decision.id }, (decision) => decisionCard(decision.id, props))}
		</section>`;
	});
	const unconfirmedSection = computed(() => {
		if (!hasUnconfirmed()) return "";
		return html`<section class=${classNames.decisions}>
			<span>${computed(() => t("unconfirmed"))}</span>
			${keyed(unconfirmed, { key: (decision) => decision.id }, (decision) => decisionCard(decision.id, props))}
		</section>`;
	});
	const empty = computed(() => (isEmpty() ? html`<span>${computed(() => t("empty"))}</span>` : ""));

	return html`<div class=${classNames.view} data-tracker-board="">
		${computed(() =>
			props().title === undefined
				? ""
				: html`<span class=${classNames.paneTitle} data-tracker-name="">${props().title}</span>`,
		)}
		<div class=${classNames.progress}>
			<span
				data-tracker-progress=${computed(() => `${done()}/${total()}`)}
			>${computed(() => t("progress", done(), total()))}</span>
			${progressTemplate(done, total)}
		</div>
		${waitingSection}
		${unconfirmedSection}
		${empty}
		<ul class=${classNames.items}>
			${keyed(items, { key: (item) => item.id }, (item) => itemRow(item.id, props))}
		</ul>
		${addRow}
		<div class=${classNames.error} role="alert">${computed(() => props().action.error() ?? "")}</div>
	</div>`;
}

/** A pending decision, or an outcome the agent assumed, with the same answer path as the request form. */
function decisionCard(id: number, props: Signal<BoardProps>): TemplateResult {
	const initial = props().held.data.tracker.decisions.find((decision) => decision.id === id);
	if (initial === undefined) throw new Error(`todos: decision #${id} disappeared`);
	const decision = computed(
		() => props().held.data.tracker.decisions.find((candidate) => candidate.id === id) ?? initial,
	);
	const classNames = props().styles;
	const t = (key: string, ...args: unknown[]): string => props().t(key, ...args);
	const answer = async (chosen: string): Promise<boolean> => {
		const write = props().write;
		if (write === undefined || chosen === "") return false;
		const result = await props().action.run((ctx) =>
			write.decideResolve({ decision: id, chosen, session: props().session }, ctx),
		);
		return result.kind === "done";
	};
	const choice = decisionChoiceTemplate({
		decision,
		disabled: computed(() => props().write === undefined),
		pending: computed(() => props().action.pending()),
		onChoose: answer,
		t,
		styles: classNames,
	});
	const confirm = computed(() => {
		if (props().write === undefined || decision().chosen === undefined) return "";
		return rawButton({
			class: classNames.option,
			disabled: computed(() => props().action.pending()),
			onclick: () => {
				const chosen = decision().chosen;
				if (chosen !== undefined) void answer(chosen);
			},
			children: computed(() => t("confirm")),
		});
	});
	const outcome = html`<div class=${classNames.options}>
		<span class=${classNames.meta}>${computed(() =>
			t("decidedAs", decision().chosen ?? "", decision().decidedBy ?? ""),
		)}</span>
		${confirm}
	</div>`;
	return html`<div class=${classNames.decision} data-tracker-decision=${id}>
		<span>${computed(() => `d-${decision().id} · ${decision().question}`)}</span>
		<span
			class=${classNames.meta}
			hidden=${computed(() => (decision().blocks.length === 0 ? undefined : "true"))}
		>${computed(() =>
			t(
				"blocks",
				decision()
					.blocks.map((item) => `#${item}`)
					.join(", "),
			),
		)}</span>
		<div hidden=${computed(() => (decision().status === "decided" ? "true" : undefined))}>${choice}</div>
		<div hidden=${computed(() => (decision().status === "decided" ? undefined : "true"))}>${outcome}</div>
	</div>`;
}

function iconButton({
	label,
	className,
	icon,
	onclick,
}: {
	readonly label: Reactive<string>;
	readonly className: string;
	readonly icon: () => TemplateResult;
	readonly onclick: () => void;
}): TemplateResult {
	return rawButton({
		class: className,
		variant: "ghost",
		ariaLabel: label,
		title: label,
		data: { "icon-button": "" },
		onclick,
		children: icon(),
	});
}

/** One checklist row. Its keyed identity survives status changes, while all mutable fields are computed bindings. */
function itemRow(id: number, props: Signal<BoardProps>): TemplateResult {
	const initial = props().held.data.tracker.items.find((item) => item.id === id);
	if (initial === undefined) throw new Error(`todos: item #${id} disappeared`);
	const item = computed(() => props().held.data.tracker.items.find((candidate) => candidate.id === id) ?? initial);
	const classNames = props().styles;
	const t = (key: string, ...args: unknown[]): string => props().t(key, ...args);
	const editing = signal<EditingMode | undefined>(undefined);
	const editText = signal("");
	const closed = computed(() => item().status !== "open");
	const parentOpen = computed(() => item().parent === undefined && !closed());
	const blockers = computed(() =>
		blockingDecisions(props().held.data.tracker, id)
			.map((decision) => `d-${decision.id}`)
			.join(", "),
	);
	const meta = computed(() => {
		const value = item();
		return [
			value.by === "user" ? t("addedByYou") : undefined,
			blockers() === "" ? undefined : t("blockedBy", blockers()),
			value.evidence,
			value.reason === undefined ? undefined : t("dropped", value.reason),
			...value.notes,
		].filter((line): line is string => line !== undefined);
	});
	const metaTemplates = computed(() => meta().map((line) => html`<span class=${classNames.meta}>${line}</span>`));

	const submitEdit = async (): Promise<void> => {
		const mode = editing.peek();
		const text = editText.peek().trim();
		const write = props().write;
		if (mode === undefined || text === "" || write === undefined) return;
		if (mode === "drop") {
			const result = await props().action.run((ctx) => write.drop({ id, reason: text }, ctx));
			if (result.kind === "done") {
				editing.set(undefined);
				editText.set("");
			}
		} else if (mode === "note") {
			const result = await props().action.run((ctx) => write.comment({ id, text, session: props().session }, ctx));
			if (result.kind === "done") {
				editing.set(undefined);
				editText.set("");
			}
		} else {
			const result = await props().action.run((ctx) => write.add({ text, parent: id }, ctx));
			if (result.kind === "done") {
				editing.set(undefined);
				editText.set("");
			}
		}
	};
	const editForm = (): TemplateResult => {
		const mode = editing();
		const placeholder = computed(() =>
			mode === "drop" ? t("reasonPlaceholder") : mode === "note" ? t("commentPlaceholder") : t("childPlaceholder"),
		);
		return html`<form
			class=${classNames.form}
			onsubmit=${(event: Event) => {
				event.preventDefault();
				void submitEdit();
			}}
		>
			<input
				aria-label=${placeholder}
				autofocus=""
				class=${`oc-field__input ${classNames.grow}`}
				placeholder=${placeholder}
				value=${editText}
			/>
			${rawButton({
				type: "submit",
				disabled: computed(() => editText().trim() === "" || props().action.pending()),
				children: computed(() => t("save")),
			})}
			${kitButton({
				variant: "ghost",
				onclick: () => editing.set(undefined),
				children: computed(() => t("cancel")),
			})}
		</form>`;
	};
	const openEditor = (mode: EditingMode): void => {
		editText.set("");
		editing.set(mode);
	};
	const actionKind = computed(() => {
		if (props().write === undefined) return "none";
		return item().status === "dropped" ? "dropped" : "open";
	});
	const actions = computed(() => {
		const kind = actionKind();
		if (kind === "none") return "";
		if (kind === "dropped") {
			return html`<span class=${classNames.actions}>
				${iconButton({
					label: computed(() => t("reopen")),
					className: classNames.reopenAction,
					icon: ArrowPathIcon,
					onclick: () => {
						const write = props().write;
						if (write !== undefined) void props().action.run((ctx) => write.reopen({ id }, ctx));
					},
				})}
			</span>`;
		}
		const drop = computed(() => {
			if (closed()) return "";
			return iconButton({
				label: computed(() => t("drop")),
				className: classNames.dropAction,
				icon: TrashIcon,
				onclick: () => openEditor("drop"),
			});
		});
		const child = computed(() => {
			if (!parentOpen()) return "";
			return iconButton({
				label: computed(() => t("child")),
				className: classNames.childAction,
				icon: ChevronRightIcon,
				onclick: () => openEditor("child"),
			});
		});
		return html`<span class=${classNames.actions}>
			${drop}
			${iconButton({
				label: computed(() => t("comment")),
				className: classNames.commentAction,
				icon: PencilSquareIcon,
				onclick: () => openEditor("note"),
			})}
			${child}
		</span>`;
	});

	return html`<li
		class=${computed(() => `${classNames.row} ${item().parent === undefined ? "" : classNames.child}`)}
		data-tracker-item=${id}
		data-tracker-status=${computed(() => item().status)}
	>
		<div class=${computed(() => `${classNames.line} ${closed() ? classNames.closed : ""}`)}>
			<span class=${classNames.main}>
				${checkboxTemplate({
					checked: computed(() => item().status === "done"),
					disabled: computed(() => props().write === undefined || item().status === "dropped"),
					label: computed(() => (closed() ? t("itemReopen", item().text) : t("itemDone", item().text))),
					onChange: (checked) => {
						const write = props().write;
						if (write === undefined) return;
						void props().action.overlap((ctx) =>
							checked ? write.check({ id }, ctx) : write.reopen({ id }, ctx),
						);
					},
				})}
				<span class=${classNames.text}>${computed(() => `#${item().id} ${item().text}`)}</span>
			</span>
			${actions}
		</div>
		${metaTemplates}
		${computed(() => (editing() === undefined ? "" : editForm()))}
	</li>`;
}
