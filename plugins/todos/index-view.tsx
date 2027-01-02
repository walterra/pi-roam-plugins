// The Todos app: every tracker of a place and of everything below it (Home: of the whole Pi; under a project: its own),
// each with its progress and the decisions waiting, filtered by name. A row opens the tracker in its own view. Read
// through a Selection, so the server gives each reader the trackers they may open and keeps the list as roles and places
// change. Pi Roam supplies the holds and links; the index itself is an ordito island.

import { type Context, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	useAction,
	useHeldEach,
	useLinks,
	useMessages,
	useSelection,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { computed, html, keyed, type Signal, signal, type TemplateResult } from "@orditojs/core";
import { AllTrackers, TrackerKind, TrackerView } from "./contract.ts";
import { messages } from "./messages.ts";
import { OrditoIsland, type Translate, useOrditoAction } from "./ordito-island.tsx";
import { progressTemplate, rawButton, type Styles } from "./ordito-ui.tsx";
import { progress } from "./rules.ts";
import styles from "./tracker-view.module.css";
import { TRACKER_READ } from "./tracker-view.tsx";

/** The app at Home (no path) or under a place: the trackers below the path's last workspace, else the whole Pi. */
export function TodosHome({ path }: AppProps) {
	return (
		<div className={styles.container}>
			<TrackersIndex workspace={path.at(-1)?.workspace ?? PI_WORKSPACE} />
		</div>
	);
}

type Summary = {
	readonly done: number;
	readonly total: number;
	readonly waiting: number;
};

/** The plain row data an ordito row needs; Pi Roam's held reference stays in the React host. */
type IndexRowData = {
	readonly id: string;
	readonly name: string;
	readonly place: string | undefined;
	readonly href: string;
	readonly summary: Summary | undefined;
};

type IndexStatus = "loading" | "unavailable" | "failed" | "ready";

type IndexProps = {
	readonly status: IndexStatus;
	readonly error: string | undefined;
	readonly rows: readonly IndexRowData[];
	readonly moreAfter: boolean;
	readonly more: (context: Context) => Promise<null>;
	readonly action: ReturnType<typeof useOrditoAction>;
	readonly t: Translate;
	readonly styles: Styles;
};

/** One tracker row, with its mutable summary read through computed bindings. */
function indexRow(row: IndexRowData, props: Signal<IndexProps>): TemplateResult {
	const current = computed(() => props().rows.find((candidate) => candidate.id === row.id) ?? row);
	const summary = computed(() => current().summary);
	const classNames = props().styles;
	const t = (key: string, ...args: unknown[]): string => props().t(key, ...args);
	const done = computed(() => summary()?.done ?? 0);
	const total = computed(() => summary()?.total ?? 0);
	const progressText = computed(() => {
		const value = summary();
		if (value === undefined) return "";
		return `${t("progress", value.done, value.total)}${value.waiting > 0 ? ` · ${t("waitingDecisions", value.waiting)}` : ""}`;
	});
	return html`<div
		class=${classNames.row}
		data-tracker-row=${row.id}
		data-tracker-done=${computed(() => {
			const value = summary();
			return value !== undefined && value.done === value.total && value.total > 0 ? "true" : "false";
		})}
	>
		<div class=${classNames.line}>
			<a class=${classNames.link} href=${computed(() => current().href)}>${computed(() => current().name)}</a>
			<span
				class=${classNames.meta}
				hidden=${computed(() => (current().place === undefined ? "true" : undefined))}
			>${computed(() => {
				const place = current().place;
				return place === undefined ? "" : t("inPlace", place);
			})}</span>
		</div>
		<div class=${classNames.progress} hidden=${computed(() => (summary() === undefined ? "true" : undefined))}>
			<span>${progressText}</span>
			${progressTemplate(done, total)}
		</div>
	</div>`;
}

/** The index's ordito view. The filter is local state, so typing never sends a hold or remounts a row. */
export function trackersIndexView(props: Signal<IndexProps>): TemplateResult {
	const filter = signal("");
	const classNames = props().styles;
	const t = (key: string, ...args: unknown[]): string => props().t(key, ...args);
	const rows = computed(() => {
		const query = filter().trim().toLowerCase();
		return props().rows.filter((row) => row.name.toLowerCase().includes(query));
	});
	const statusText = computed(() => {
		switch (props().status) {
			case "loading":
				return t("loading");
			case "unavailable":
				return t("homeEmpty");
			case "failed":
				return props().error ?? "";
			default:
				return "";
		}
	});
	const ready = computed(() => props().status === "ready");
	const empty = computed(() => ready() && props().rows.length === 0);
	const showMore = computed(() => ready() && props().moreAfter);
	const filterInput = computed(() => {
		if (!ready()) return "";
		return html`<input
			aria-label=${computed(() => t("filter"))}
			class=${`oc-field__input ${classNames.filter}`}
			placeholder=${computed(() => t("filter"))}
			value=${filter}
		/>`;
	});
	const statusMessage = computed(() => {
		if (ready()) return "";
		return html`<div
			class=${classNames.status}
			role=${computed(() => (props().status === "failed" ? "alert" : undefined))}
		>${statusText}</div>`;
	});
	const emptyMessage = computed(() => {
		if (!empty()) return "";
		return html`<span>${computed(() => t("homeEmpty"))}</span>`;
	});
	const moreButton = computed(() => {
		if (!showMore()) return "";
		return rawButton({
			variant: "ghost",
			disabled: computed(() => props().action.pending()),
			onclick: () => {
				void props().action.run((context) => props().more(context));
			},
			children: computed(() => t("more")),
		});
	});
	return html`<div class=${classNames.index} data-tracker-index="">
		${filterInput}
		${statusMessage}
		${emptyMessage}
		<div class=${classNames.items}>
			${keyed(rows, { key: (row) => row.id }, (row) => indexRow(row, props))}
		</div>
		${moreButton}
		<div class=${classNames.error} role="alert">${computed(() => props().action.error() ?? "")}</div>
	</div>`;
}

/** Pi Roam's host: selection, names, links and held tracker summaries feed one ordito index island. */
export function TrackersIndex({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const list = useSelection(AllTrackers, { workspace });
	const action = useAction();
	const bridge = useOrditoAction(action);
	const links = useLinks();
	// The places' names, asked once for all the rows shown.
	const names = useTargetNames({ workspaces: list.kind === "ready" ? list.rows.map(({ parent }) => parent) : [] });
	const params = list.kind === "ready" ? list.rows.map((row) => ({ workspace: row.parent, thing: row.row })) : [];
	const holds = useHeldEach(TrackerKind.contract, params, TRACKER_READ);
	const rows: IndexRowData[] =
		list.kind === "ready"
			? list.rows.map((row, index) => {
					const hold = holds[index];
					const tracker = hold?.kind === "ready" ? hold.held.data.tracker : undefined;
					const summary: Summary | undefined =
						tracker === undefined
							? undefined
							: {
									...progress(tracker),
									waiting: tracker.decisions.filter((decision) => decision.status === "pending").length,
								};
					return {
						id: row.row,
						name: row.name,
						place: names.workspaces.get(row.parent)?.name,
						href: links.href(
							{ kind: "thing", workspace: row.parent, thing: row.row },
							{ kind: "view", view: TrackerView },
						),
						summary,
					};
				})
			: [];
	const status: IndexStatus = list.kind === "ready" ? "ready" : list.kind;
	return (
		<OrditoIsland
			props={{
				status,
				error: list.kind === "failed" ? list.error : undefined,
				rows,
				moreAfter: list.kind === "ready" && list.moreAfter,
				more: list.kind === "ready" ? list.more : async () => null,
				action: bridge,
				t: t as unknown as Translate,
				styles: styles as Styles,
			}}
			view={trackersIndexView}
		/>
	);
}
