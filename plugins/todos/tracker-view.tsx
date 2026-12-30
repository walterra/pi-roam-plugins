// The tracker board: progress, the decisions waiting for a person, and the checklist, live. Ticks, drops, notes, new
// items and answers go through the kind's methods, so they meet the same rules as the agent's calls; a person's tick
// never waits for a decision. Without Write the board only reads.

import { Button, Checkbox, Input, Meter, Stack, Text } from "@earendil-works/elanor-react";
import { type Context, type RequestId, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type ThingViewProps, useAction, useMessages, useRequest } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import type { TrackerKind } from "./contract.ts";
import { DecisionChoice } from "./decision-choice.tsx";
import { messages } from "./messages.ts";
import type { Decision, Item, Tracker } from "./model.ts";
import { blockingDecisions, orderedItems, progress } from "./rules.ts";
import styles from "./tracker-view.module.css";

/** What the board reads of the tracker. */
export const TRACKER_READ = ["tracker"] as const;

type Props = ThingViewProps<typeof TrackerKind, typeof TRACKER_READ>;
type Write = NonNullable<Props["held"]["can"]["write"]>;

/** What an item's open form is for. */
type Editing = { readonly id: number; readonly mode: "drop" | "note" | "child" };

/** The tracker's view where a thing opens: asked from the place it is opened through, which is the session beside a chat. */
export function TrackerScreen({ held, workspace }: Props) {
	return <TrackerBoard held={held} session={sessionOf(workspace)} />;
}

/**
 * The board over a held tracker. `session` is the session its comments and answers are said in (its agent hears them):
 * the session whose pane shows the board.
 */
export function TrackerBoard({ held, session }: { readonly held: Props["held"]; readonly session: SessionId }) {
	const tracker: Tracker = held.data.tracker;
	const write = held.can.write;
	const action = useAction(held);
	const { t } = useMessages(messages);
	const { done, total } = progress(tracker);
	const waiting = tracker.decisions.filter((decision) => decision.status === "pending");
	const unconfirmed = tracker.decisions.filter(
		(decision) => decision.status === "decided" && decision.decidedBy !== "user",
	);
	const items = orderedItems(tracker);
	return (
		<div className={styles.view} data-tracker-board="">
			<div className={styles.progress}>
				<Text data-tracker-progress={`${done}/${total}`}>{t("progress", done, total)}</Text>
				<Meter.Root max={Math.max(total, 1)} value={done}>
					<Meter.Track>
						<Meter.Indicator />
					</Meter.Track>
				</Meter.Root>
			</div>
			{waiting.length > 0 && (
				<Stack gap="small" data-tracker-decisions="">
					<Text>{t("decisions")}</Text>
					{waiting.map((decision) => (
						<DecisionCard action={action} decision={decision} key={decision.id} session={session} write={write} />
					))}
				</Stack>
			)}
			{unconfirmed.length > 0 && (
				<Stack gap="small">
					<Text>{t("unconfirmed")}</Text>
					{unconfirmed.map((decision) => (
						<DecisionCard action={action} decision={decision} key={decision.id} session={session} write={write} />
					))}
				</Stack>
			)}
			{items.length === 0 ? (
				<Text>{t("empty")}</Text>
			) : (
				<ul className={styles.items}>
					{items.map((item) => (
						<ItemRow
							action={action}
							item={item}
							key={item.id}
							session={session}
							tracker={tracker}
							write={write}
						/>
					))}
				</ul>
			)}
			{write !== undefined && <AddRow action={action} onAdd={(text, ctx) => write.add({ text }, ctx)} />}
			<ErrorLine text={action.error} />
		</div>
	);
}

type ActionOf = ReturnType<typeof useAction>;

/**
 * A pending decision, or an outcome the agent assumed: its options and a field for a person's own words. A decision the
 * agent raised a request for is answered through that request's form (the same as the card under its call), so the
 * request settles and the agent wakes with the answer; else, or once the request is gone, on the board's own.
 */
function DecisionCard({
	decision,
	write,
	action,
	session,
}: {
	readonly decision: Decision;
	readonly write: Write | undefined;
	readonly action: ActionOf;
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const answer = async (chosen: string): Promise<boolean> => {
		if (write === undefined || chosen === "") return false;
		const result = await action.run((ctx) => write.decideResolve({ decision: decision.id, chosen, session }, ctx));
		return result.kind === "done";
	};
	const blocked = decision.blocks.map((id) => `#${id}`).join(", ");
	return (
		<div className={styles.decision} data-tracker-decision={decision.id}>
			<Text>{`d-${decision.id} · ${decision.question}`}</Text>
			{blocked !== "" && <Text className={styles.meta}>{t("blocks", blocked)}</Text>}
			{decision.status === "decided" ? (
				<>
					<Text className={styles.meta}>{t("decidedAs", decision.chosen ?? "", decision.decidedBy ?? "")}</Text>
					{write !== undefined && decision.chosen !== undefined && (
						<div className={styles.options}>
							<Button onClick={() => void answer(decision.chosen ?? "")} pending={action.pending}>
								{t("confirm")}
							</Button>
						</div>
					)}
				</>
			) : decision.request !== undefined ? (
				<AskedByRequest
					request={decision.request as RequestId}
					fallback={
						<DecisionChoice
							decision={decision}
							disabled={write === undefined}
							onChoose={answer}
							pending={action.pending}
						/>
					}
				/>
			) : (
				<DecisionChoice
					decision={decision}
					disabled={write === undefined}
					onChoose={answer}
					pending={action.pending}
				/>
			)}
		</div>
	);
}

/** The request's own form while it is open and the reader may answer it; else `fallback`. */
function AskedByRequest({ request, fallback }: { readonly request: RequestId; readonly fallback: ReactNode }) {
	const state = useRequest(request);
	const view = state.shown;
	if (view === undefined || view.outcome !== null || !view.canAnswer || !state.supported) return fallback;
	return <>{state.renderForm()}</>;
}

/** One item: its box, its text and what came of it, and the forms a person opens on it. */
function ItemRow({
	item,
	tracker,
	write,
	action,
	session,
}: {
	readonly item: Item;
	readonly tracker: Tracker;
	readonly write: Write | undefined;
	readonly action: ActionOf;
	readonly session: SessionId;
}) {
	const { t } = useMessages(messages);
	const [editing, setEditing] = useState<Editing | undefined>(undefined);
	const closed = item.status !== "open";
	const blockers = blockingDecisions(tracker, item.id)
		.map((decision) => `d-${decision.id}`)
		.join(", ");
	const parentOpen = item.parent === undefined && !closed;
	const meta = [
		item.by === "user" ? t("addedByYou") : undefined,
		blockers === "" ? undefined : t("blockedBy", blockers),
		item.evidence,
		item.reason === undefined ? undefined : t("dropped", item.reason),
		...item.notes,
	].filter((line): line is string => line !== undefined);
	const submit = async (text: string, mode: Editing["mode"]) => {
		if (write === undefined) return undefined;
		const result = await action.run((ctx) =>
			mode === "drop"
				? write.drop({ id: item.id, reason: text }, ctx)
				: mode === "note"
					? write.comment({ id: item.id, text, session }, ctx)
					: write.add({ text, parent: item.id }, ctx),
		);
		if (result.kind === "done") setEditing(undefined);
		return result;
	};
	return (
		<li
			className={`${styles.row} ${item.parent === undefined ? "" : styles.child}`}
			data-tracker-item={item.id}
			data-tracker-status={item.status}
		>
			<div className={`${styles.line} ${closed ? styles.closed : ""}`}>
				<Checkbox.Root
					aria-label={closed ? t("itemReopen", item.text) : t("itemDone", item.text)}
					checked={item.status === "done"}
					disabled={write === undefined || item.status === "dropped"}
					onCheckedChange={(checked: boolean) =>
						void action.overlap((ctx) =>
							checked ? write?.check({ id: item.id }, ctx) : write?.reopen({ id: item.id }, ctx),
						)
					}
				>
					<Checkbox.Indicator />
				</Checkbox.Root>
				<Text className={styles.text}>{`#${item.id} ${item.text}`}</Text>
				{write !== undefined && (
					<span className={styles.actions}>
						{item.status === "dropped" ? (
							<Button
								density="compact"
								hierarchy="tertiary"
								onClick={() => void action.run((ctx) => write.reopen({ id: item.id }, ctx))}
							>
								{t("reopen")}
							</Button>
						) : (
							<>
								{!closed && (
									<Button
										density="compact"
										hierarchy="tertiary"
										onClick={() => setEditing({ id: item.id, mode: "drop" })}
									>
										{t("drop")}
									</Button>
								)}
								<Button
									density="compact"
									hierarchy="tertiary"
									onClick={() => setEditing({ id: item.id, mode: "note" })}
								>
									{t("comment")}
								</Button>
								{parentOpen && (
									<Button
										density="compact"
										hierarchy="tertiary"
										onClick={() => setEditing({ id: item.id, mode: "child" })}
									>
										{t("child")}
									</Button>
								)}
							</>
						)}
					</span>
				)}
			</div>
			{meta.map((line) => (
				<Text className={styles.meta} key={line}>
					{line}
				</Text>
			))}
			{editing !== undefined && (
				<EditForm
					key={editing.mode}
					mode={editing.mode}
					onCancel={() => setEditing(undefined)}
					onSubmit={(text) => submit(text, editing.mode)}
				/>
			)}
		</li>
	);
}

/** The one-line form under an item: a reason, a note or a child's text. */
function EditForm({
	mode,
	onSubmit,
	onCancel,
}: {
	readonly mode: Editing["mode"];
	readonly onSubmit: (text: string) => Promise<unknown>;
	readonly onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const [text, setText] = useState("");
	const placeholder =
		mode === "drop" ? t("reasonPlaceholder") : mode === "note" ? t("commentPlaceholder") : t("childPlaceholder");
	return (
		<form
			className={styles.form}
			onSubmit={(event) => {
				event.preventDefault();
				void onSubmit(text.trim());
			}}
		>
			<Input
				aria-label={placeholder}
				autoFocus
				className={styles.grow}
				onValueChange={setText}
				placeholder={placeholder}
				value={text}
			/>
			<Button disabled={text.trim() === ""} type="submit">
				{t("save")}
			</Button>
			<Button hierarchy="tertiary" onClick={onCancel}>
				{t("cancel")}
			</Button>
		</form>
	);
}

/** The box that adds a top-level item, marked as the person's. */
function AddRow({
	action,
	onAdd,
}: {
	readonly action: ActionOf;
	readonly onAdd: (text: string, ctx: Context) => Promise<unknown>;
}) {
	const { t } = useMessages(messages);
	const [text, setText] = useState("");
	return (
		<form
			className={styles.form}
			onSubmit={async (event) => {
				event.preventDefault();
				const sent = text.trim();
				const result = await action.run((ctx) => onAdd(sent, ctx));
				if (result.kind === "done") setText("");
			}}
		>
			<Input
				aria-label={t("addPlaceholder")}
				className={styles.grow}
				data-tracker-add=""
				onValueChange={setText}
				placeholder={t("addPlaceholder")}
				value={text}
			/>
			<Button disabled={text.trim() === ""} pending={action.pending} type="submit">
				{t("add")}
			</Button>
		</form>
	);
}
