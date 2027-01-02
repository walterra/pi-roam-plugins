// The app-wide SDLC workflows overview. It aggregates the run things visible in each accessible workspace below the
// current place and links to their existing run views; the run remains the only source of state and authorization.

import { Stack, Text } from "@earendil-works/elanor-react";
import {
	compareNames,
	type IdOf,
	idOf,
	matchesWords,
	PI_WORKSPACE,
	type RolePlaceRow,
	ThingsList,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	ErrorLine,
	type Hold,
	RowList,
	RowNote,
	SearchField,
	TaskAltIcon,
	useHeldEach,
	useLinks,
	useMessages,
	useRolePlaces,
	useThing,
	ValueRow,
	type WholeHold,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import { RunKind, RunView } from "./contract.ts";
import { messages } from "./messages.ts";

type WorkflowEntry = { readonly name: string; readonly thing: IdOf<typeof RunKind>; readonly workspace: WorkspaceId };
type WorkflowList = WholeHold<WorkflowEntry>;
type ThingListHold = Hold<typeof ThingsList, ["list"]>;

/** The app's current workspace is the last path row; at home it is Pi. */
export function WorkflowsAppView({ root, path }: AppProps) {
	const workspace = path.at(-1)?.workspace ?? root ?? PI_WORKSPACE;
	return <WorkflowsOverview key={workspace} workspace={workspace} />;
}

function WorkflowsOverview({ workspace }: { readonly workspace: WorkspaceId }) {
	const [query, setQuery] = useState("");
	const places = useRolePlaces(workspace, {});
	const placeRows = places.kind === "ready" ? places.rows : [];
	const params = placeRows.map((place) => ({ workspace: place.workspace, kind: RunKind.name, from: "here" as const }));
	const lists = useHeldEach(ThingsList, params, ["list"]);
	const listed = useMemo(() => aggregateRuns(places, lists), [places, lists]);
	return <WorkflowsOverviewContent listed={listed} onQuery={setQuery} query={query} />;
}

/** Aggregate only runs in workspaces where the caller has a role; each thing list still filters unreadable runs. */
function aggregateRuns(places: WholeHold<RolePlaceRow>, lists: readonly ThingListHold[]): WorkflowList {
	if (places.kind === "loading") return { kind: "loading" };
	if (places.kind === "unavailable") return { kind: "unavailable", why: places.why };
	if (places.kind === "failed") return { kind: "failed", error: places.error };
	const rows: WorkflowEntry[] = [];
	for (const [index, place] of places.rows.entries()) {
		const hold = lists[index];
		if (hold === undefined || hold.kind === "loading") return { kind: "loading" };
		if (hold.kind === "unavailable") return { kind: "unavailable", why: hold.why };
		if (hold.kind === "failed") return { kind: "failed", error: hold.error };
		for (const row of hold.held.data.list.rows) {
			const thing = idOf(RunKind, row);
			if (thing !== undefined) rows.push({ name: row.name, thing, workspace: place.workspace });
		}
	}
	return { kind: "ready", rows };
}

/** The overview's states, separate from its list holds so each state can be tested without a server response. */
export function WorkflowsOverviewContent({
	listed,
	onQuery,
	query,
}: {
	readonly listed: WorkflowList;
	readonly onQuery: (value: string) => void;
	readonly query: string;
}) {
	const { t } = useMessages(messages);
	const rows =
		listed.kind === "ready"
			? listed.rows.filter((entry) => matchesWords(entry.name, query)).toSorted(compareNames)
			: [];
	return (
		<Stack gap="medium" data-sdlc-workflows="">
			<Text>{t("workflowsTitle")}</Text>
			<SearchField autoFocus={false} onChange={onQuery} placeholder={t("searchWorkflows")} value={query} />
			{listed.kind === "loading" ? <RowNote>{t("loadingWorkflows")}</RowNote> : null}
			{listed.kind === "unavailable" ? <RowNote>{listed.why ?? t("unavailableWorkflows")}</RowNote> : null}
			{listed.kind === "failed" ? <ErrorLine text={listed.error} /> : null}
			{listed.kind === "ready" && rows.length === 0 ? (
				<RowNote>{query === "" ? t("noWorkflows") : t("noWorkflowMatches")}</RowNote>
			) : null}
			{listed.kind === "ready" && rows.length > 0 ? (
				<RowList data={{ "data-sdlc-workflow-list": "" }}>
					{rows.map((entry) => (
						<WorkflowRow entry={entry} key={entry.thing} />
					))}
				</RowList>
			) : null}
		</Stack>
	);
}

function WorkflowRow({ entry }: { readonly entry: WorkflowEntry }) {
	const links = useLinks();
	const hold = useThing(RunKind, entry.workspace, entry.thing, ["run"]);
	const status =
		hold.kind === "ready"
			? hold.held.data.run.status
			: hold.kind === "failed"
				? "Error"
				: hold.kind === "unavailable"
					? "Unavailable"
					: "Loading…";
	const description = hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? hold.why : undefined;
	return (
		<ValueRow
			data={{ "data-sdlc-workflow-row": entry.thing, "data-sdlc-workflow-status": status }}
			description={description}
			href={links.href(
				{ kind: "thing", workspace: entry.workspace, thing: entry.thing },
				{ kind: "view", view: RunView },
			)}
			Icon={TaskAltIcon}
			label={entry.name}
			value={status}
		/>
	);
}
