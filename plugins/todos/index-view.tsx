// The Todos app: every tracker of a place and of everything below it (Home: of the whole Pi; under a project: its own),
// each with its progress and the decisions waiting, grouped into the ones still open and the finished, filtered by
// name. A row opens the tracker in its own view. Read through a Selection, so the server gives each reader the trackers
// they may open and keeps the list as roles and places change.

import { Button, ButtonLink, Container, Input, Meter, Stack, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type SelectionRow, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	ErrorLine,
	useAction,
	useLinks,
	useMessages,
	useSelection,
	useTargetNames,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { AllTrackers, type TrackerId, TrackerKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { progress } from "./rules.ts";
import styles from "./tracker-view.module.css";
import { TRACKER_READ } from "./tracker-view.tsx";

/** The app at Home (no path) or under a place: the trackers below the path's last workspace, else the whole Pi. */
export function TodosHome({ path }: AppProps) {
	return (
		<Container>
			<TrackersIndex workspace={path.at(-1)?.workspace ?? PI_WORKSPACE} />
		</Container>
	);
}

/** One tracker as the index reads it: its row, and what it reads of the tracker once held. */
type Summary = {
	readonly row: SelectionRow<ThingId>;
	readonly done: number;
	readonly total: number;
	readonly waiting: number;
};

export function TrackersIndex({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const list = useSelection(AllTrackers, { workspace });
	const action = useAction();
	const [filter, setFilter] = useState("");
	// The places' names, asked once for all the rows shown.
	const names = useTargetNames({ workspaces: list.kind === "ready" ? list.rows.map(({ parent }) => parent) : [] });
	if (list.kind === "loading") return <Text>{t("loading")}</Text>;
	if (list.kind === "unavailable") return <Text>{t("homeEmpty")}</Text>;
	if (list.kind === "failed") return <ErrorLine text={list.error} />;
	const rows = list.rows.filter((row) => row.name.toLowerCase().includes(filter.trim().toLowerCase()));
	return (
		<Stack gap="medium" data-tracker-index="">
			<Input aria-label={t("filter")} onValueChange={setFilter} placeholder={t("filter")} value={filter} />
			{list.rows.length === 0 && <Text>{t("homeEmpty")}</Text>}
			<div className={styles.items}>
				{rows.map((row) => (
					<IndexRow key={row.row} place={names.workspaces.get(row.parent)?.name} row={row} />
				))}
			</div>
			{list.moreAfter && (
				<Button
					hierarchy="tertiary"
					onClick={() => void action.run((ctx) => list.more(ctx))}
					pending={action.pending}
				>
					{t("more")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** One tracker: its name as a link, where it lives, its progress and the decisions waiting. */
function IndexRow({ row, place }: { readonly row: SelectionRow<ThingId>; readonly place: string | undefined }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useThing(TrackerKind, row.parent, row.row as TrackerId, TRACKER_READ);
	const summary: Summary | undefined =
		hold.kind === "ready"
			? {
					row,
					...progress(hold.held.data.tracker),
					waiting: hold.held.data.tracker.decisions.filter((decision) => decision.status === "pending").length,
				}
			: undefined;
	return (
		<div
			className={styles.row}
			data-tracker-row={row.row}
			data-tracker-done={summary !== undefined && summary.done === summary.total && summary.total > 0}
		>
			<div className={styles.line}>
				<ButtonLink
					hierarchy="tertiary"
					href={links.href({ kind: "thing", workspace: row.parent, thing: row.row })}
				>
					{row.name}
				</ButtonLink>
				{place !== undefined && <Text className={styles.meta}>{t("inPlace", place)}</Text>}
			</div>
			{summary !== undefined && (
				<div className={styles.progress}>
					<Text>
						{t("progress", summary.done, summary.total)}
						{summary.waiting > 0 ? ` · ${t("waitingDecisions", summary.waiting)}` : ""}
					</Text>
					<Meter.Root max={Math.max(summary.total, 1)} value={summary.done}>
						<Meter.Track>
							<Meter.Indicator />
						</Meter.Track>
					</Meter.Root>
				</div>
			)}
		</div>
	);
}
