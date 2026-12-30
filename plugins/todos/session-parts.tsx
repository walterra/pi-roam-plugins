// What the plugin adds to a session's frame: the Todos pane beside the chat (the boards of the trackers the session
// holds, the nearest first), and a chip (progress of the nearest tracker, decisions waiting) that opens it: in the
// composer footer, where the Coding app shows it, and in the header of a frame another app places.

import { Chip, Stack, Text } from "@earendil-works/elanor-react";
import type { ThingListRow } from "@earendil-works/pi-roam/v1";
import { ErrorLine, TaskAltIcon, useMessages, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import {
	type ComposerButtonProps,
	type SessionPartProps,
	type SidePartProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type TrackerId, TrackerKind } from "./contract.ts";
import { TrackersPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { progress } from "./rules.ts";
import { TRACKER_READ, TrackerBoard } from "./tracker-view.tsx";

/** The trackers a session holds, the nearest last as the harness lists them. */
function useTrackers(session: SessionPartProps["session"]) {
	return useThings(session, { kind: TrackerKind });
}

/** The pane: one board per tracker the session holds, the nearest on top. */
export function TrackersPaneView({ session }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const list = useTrackers(session);
	if (list.kind === "loading") return <Text>{t("loading")}</Text>;
	if (list.kind !== "ready") return <ErrorLine text={list.kind === "failed" ? list.error : t("noTrackers")} />;
	if (list.rows.length === 0) return <Text>{t("noTrackers")}</Text>;
	const several = list.rows.length > 1;
	return (
		<Stack gap="large" data-tracker-pane="">
			{[...list.rows].reverse().map((row) => (
				<PaneTracker key={row.thing} row={row} session={session} titled={several} />
			))}
		</Stack>
	);
}

function PaneTracker({
	row,
	session,
	titled,
}: {
	readonly row: ThingListRow;
	readonly session: SessionPartProps["session"];
	readonly titled: boolean;
}) {
	const hold = useThing(TrackerKind, session, row.thing as TrackerId, TRACKER_READ);
	if (hold.kind !== "ready") return null;
	return (
		<Stack gap="small">
			{titled && <Text data-tracker-name="">{row.name}</Text>}
			<TrackerBoard held={hold.held} session={session} />
		</Stack>
	);
}

/**
 * The chip in the composer's footer row (the Coding app draws no header row of its own, so this is where it shows
 * there): nothing outside a session, and nothing while the session holds no tracker.
 */
export function ComposerChip({ where }: ComposerButtonProps) {
	if (where.session === undefined) return null;
	return <SessionChip conversation={where.conversation as never} session={where.session} />;
}

/** The header chip (a frame another app places draws one): nothing while the session holds no tracker. */
export function SessionChip({ session }: SessionPartProps) {
	const list = useTrackers(session);
	const row = list.kind === "ready" ? list.rows.at(-1) : undefined;
	if (row === undefined) return null;
	return <ChipOf row={row} session={session} />;
}

function ChipOf({ row, session }: { readonly row: ThingListRow; readonly session: SessionPartProps["session"] }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	const hold = useThing(TrackerKind, session, row.thing as TrackerId, TRACKER_READ);
	if (hold.kind !== "ready") return null;
	const tracker = hold.held.data.tracker;
	const { done, total } = progress(tracker);
	const waiting = tracker.decisions.filter((decision) => decision.status === "pending").length;
	return (
		<Chip.Root
			aria-label={t("chipOpen")}
			data-tracker-chip=""
			density="compact"
			render={<button onClick={() => side?.open(TrackersPane)} type="button" />}
			semantic={waiting > 0 ? "warning" : "neutral"}
			variant="soft"
		>
			<Chip.Icon>
				<TaskAltIcon />
			</Chip.Icon>
			<Chip.Label>{t("chip", done, total)}</Chip.Label>
			{waiting > 0 && <Chip.Label>{t("chipDecisions", waiting)}</Chip.Label>}
		</Chip.Root>
	);
}
