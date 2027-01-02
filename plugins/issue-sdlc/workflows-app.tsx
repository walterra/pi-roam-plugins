// The app-wide SDLC workflows overview. It lists the run things visible in the current workspace and links to their
// existing run views; the run remains the only source of workflow state and authorization.

import { Stack, Text } from "@earendil-works/elanor-react";
import {
	compareNames,
	type IdOf,
	idOf,
	matchesWords,
	PI_WORKSPACE,
	type ThingListRow,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	ErrorLine,
	NotAvailable,
	RowList,
	RowNote,
	SearchField,
	TaskAltIcon,
	useLinks,
	useMessages,
	useThing,
	useThings,
	useWorkspace,
	ValueRow,
	type WholeHold,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { RunKind, RunView } from "./contract.ts";
import { messages } from "./messages.ts";

const INFO = ["info"] as const;

/** The app's current workspace is the last path row; at home it is Pi, once Pi's id has answered. */
export function WorkflowsAppView({ root, path }: AppProps) {
	const home = root === null && path.length === 0;
	const pi = useWorkspace(home ? PI_WORKSPACE : undefined, INFO);
	if (home && pi.kind === "unavailable") return <NotAvailable />;
	if (home && pi.kind === "failed") return <ErrorLine text={pi.error} />;
	const workspace = path.at(-1)?.workspace ?? root ?? (pi.kind === "ready" ? pi.held.data.info.workspace : undefined);
	if (workspace === undefined) return null;
	return <WorkflowsOverview key={workspace} workspace={workspace} />;
}

function WorkflowsOverview({ workspace }: { readonly workspace: WorkspaceId }) {
	const [query, setQuery] = useState("");
	const listed = useThings(workspace, { kind: RunKind, from: "here" });
	return <WorkflowsOverviewContent listed={listed} onQuery={setQuery} query={query} workspace={workspace} />;
}

/** The overview's states, separate from its list hold so each state can be tested without a server response. */
export function WorkflowsOverviewContent({
	listed,
	onQuery,
	query,
	workspace,
}: {
	readonly listed: WholeHold<ThingListRow>;
	readonly onQuery: (value: string) => void;
	readonly query: string;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const rows =
		listed.kind === "ready"
			? listed.rows
					.flatMap((row) => {
						const thing = idOf(RunKind, row);
						return thing === undefined || !row.letIn || row.hidden ? [] : [{ row, thing }];
					})
					.filter(({ row }) => matchesWords(row.name, query))
					.toSorted((a, b) => compareNames(a.row, b.row))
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
					{rows.map(({ row, thing }) => (
						<WorkflowRow key={thing} row={row} thing={thing} workspace={workspace} />
					))}
				</RowList>
			) : null}
		</Stack>
	);
}

function WorkflowRow({
	row,
	thing,
	workspace,
}: {
	readonly row: ThingListRow;
	readonly thing: IdOf<typeof RunKind>;
	readonly workspace: WorkspaceId;
}) {
	const links = useLinks();
	const hold = useThing(RunKind, workspace, thing, ["run"]);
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
			data={{ "data-sdlc-workflow-row": thing, "data-sdlc-workflow-status": status }}
			description={description}
			href={links.href({ kind: "thing", workspace, thing }, { kind: "view", view: RunView })}
			Icon={TaskAltIcon}
			label={row.name}
			value={status}
		/>
	);
}
