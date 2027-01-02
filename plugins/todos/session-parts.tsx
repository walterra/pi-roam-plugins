// What the plugin adds to a session's frame: the Todos pane beside the chat (the boards of the trackers the session
// holds, the nearest first), and a chip (progress of the nearest tracker, decisions waiting) that opens it: in the
// composer footer, where the Coding app shows it, and in the header of a frame another app places. Pi Roam owns the
// session holds and side navigation; the visible chip and messages are ordito islands.

import type { ThingListRow } from "@earendil-works/pi-roam/v1";
import { useMessages, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import {
	type ComposerButtonProps,
	type SessionPartProps,
	type SidePartProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { computed, html, type Signal, type TemplateResult } from "@orditojs/core";
import { CheckIcon } from "@orditojs/icons/heroicons";
import { type TrackerId, TrackerKind } from "./contract.ts";
import { TrackersPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { OrditoIsland, type Translate } from "./ordito-island.tsx";
import { rawButton, type Styles } from "./ordito-ui.tsx";
import { progress } from "./rules.ts";
import styles from "./tracker-view.module.css";
import { TRACKER_READ, TrackerBoard } from "./tracker-view.tsx";

/** The trackers a session holds, the nearest last as the harness lists them. */
function useTrackers(session: SessionPartProps["session"]) {
	return useThings(session, { kind: TrackerKind });
}

type MessageProps = {
	readonly text: string;
	readonly role?: "alert" | undefined;
};

function messageView(props: Signal<MessageProps>): TemplateResult {
	return html`<div role=${computed(() => props().role)}>${computed(() => props().text)}</div>`;
}

/** A small translated message without pulling Elanor into the session parts. */
function Message({ text, role }: MessageProps) {
	return <OrditoIsland props={{ text, role }} view={messageView} />;
}

/** The pane: one board per tracker the session holds, the nearest on top. */
export function TrackersPaneView({ session }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const list = useTrackers(session);
	if (list.kind === "loading") return <Message text={t("loading")} />;
	if (list.kind !== "ready") {
		return (
			<Message
				text={list.kind === "failed" ? list.error : t("noTrackers")}
				role={list.kind === "failed" ? "alert" : undefined}
			/>
		);
	}
	if (list.rows.length === 0) return <Message text={t("noTrackers")} />;
	const several = list.rows.length > 1;
	return (
		<div className={styles.pane} data-tracker-pane="">
			{[...list.rows].reverse().map((row) => (
				<PaneTracker key={row.thing} row={row} session={session} titled={several} />
			))}
		</div>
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
		<div className={styles.paneTracker}>
			<TrackerBoard held={hold.held} session={session} title={titled ? row.name : undefined} />
		</div>
	);
}

type ChipProps = {
	readonly done: number;
	readonly total: number;
	readonly waiting: number;
	readonly open: () => void;
	readonly t: Translate;
	readonly styles: Styles;
};

function chipView(props: Signal<ChipProps>): TemplateResult {
	const classNames = props().styles;
	const t = (key: string, ...args: unknown[]): string => props().t(key, ...args);
	return rawButton({
		class: computed(() => `${classNames.chip}${props().waiting > 0 ? ` ${classNames.chipWarning}` : ""}`),
		variant: "ghost",
		ariaLabel: computed(() => t("chipOpen")),
		data: { "tracker-chip": "" },
		onclick: () => props().open(),
		children: html`<span class=${classNames.chipIcon}>${CheckIcon()}</span><span>${computed(
			() =>
				`${t("chip", props().done, props().total)}${props().waiting > 0 ? ` · ${t("chipDecisions", props().waiting)}` : ""}`,
		)}</span>`,
	});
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
		<OrditoIsland
			props={{
				done,
				total,
				waiting,
				open: () => side?.open(TrackersPane),
				t: t as unknown as Translate,
				styles: styles as Styles,
			}}
			view={chipView}
		/>
	);
}
