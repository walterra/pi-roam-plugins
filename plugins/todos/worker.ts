// The tracker kind on a session's worker. The checklist tools are direct tools of a harness part: they exist while a
// tracker is held (in the session, or in a project above it), so a session without one pays no tool schemas, and each
// acts on the nearest held tracker unless `tracker` names another. The part also gives the prompt: the rules (constant)
// and a digest of each held tracker, rendered from live state (Durable sends only what changed). `make`, which needs no
// tracker held, is the kind's own tool behind code mode. A mentioned tracker expands to its digest.

import {
	agentTool,
	arr,
	bool,
	defineFacet,
	described,
	int,
	invalid,
	obj,
	opt,
	type RequestId,
	SessionRequestWrites,
	sessionOf,
	str,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	type HarnessTool,
	type HeldThing,
	MAKER_NOTE,
	makeAsAgents,
	type SessionObjects,
	Shows,
	thingHarness,
	thingTools,
	WORKSPACE_FROM,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { thingMention } from "@earendil-works/pi-roam/v1/worker/mentions";
import { DecisionRequest, TrackerId, TrackerKind } from "./contract.ts";
import { formatDigest, RULES } from "./digest.ts";
import { type Decision, DecisionOption, type DecisionOption as DecisionOptionValue } from "./model.ts";
import { renderDecisionLines, renderLines } from "./rules.ts";

type Held = HeldThing<typeof TrackerKind>;

/** A tool's installed name: `walterra__todos__tracker__<verb>`. */
const named = (verb: string) => agentTool(TrackerKind.name, verb);

const DESCRIPTION = "Todo trackers: the checklists and decisions you keep for a task, watched by people.";

const INSTRUCTIONS =
	"A tracker is a checklist the people in the session can see and change beside the chat. While one is in your " +
	"session (or in the project above it) its tools are offered to you directly, and its rules are in your prompt. " +
	"Make one with make when the person asks for tracking and none exists.";

/** Where a tracker's id comes from, for the tools that take one. */
const TRACKER_FROM =
	"`tracker`: only when several trackers are in your session; the id shown in the tracker's digest (default: the " +
	"nearest one, listed last)";

const TrackerArg = opt(described(TrackerId, `The tracker to act on. ${TRACKER_FROM}.`));

export default defineFacet((_host, self) => {
	thingTools(self, TrackerKind, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		tools: ({ here }) => [make(here)],
	});
	thingHarness(self, TrackerKind, (things) => ({
		tools: things.length === 0 ? [] : trackerTools(things),
		prompt: things.length === 0 ? [] : [{ key: "todo-rules", render: () => RULES }, digestSection(things)],
	}));
	thingMention(self, TrackerKind, {
		expand: async (tracker) => {
			const read = withTicks(tracker, "read");
			if (read === undefined) return { kind: "unavailable" };
			return {
				kind: "expanded",
				content: [{ type: "text", text: formatDigest(tracker.name.value, read.tracker.value) }],
			};
		},
	});
});

/** The digest of every held tracker, nearest last; `undefined` while none can be read. */
function digestSection(things: readonly Held[]) {
	return {
		key: "todos",
		render: () => {
			const several = things.length > 1;
			const blocks = things.flatMap(({ thing, ref }) => {
				const read = withTicks(ref, "read");
				if (read === undefined) return [];
				const name = ref.name.value;
				return [formatDigest(several ? `${name} (id ${thing})` : name, read.tracker.value)];
			});
			if (blocks.length === 0) return undefined;
			const where = several ? "\n(Your tools act on the last tracker listed unless you pass `tracker`.)" : "";
			return `${blocks.join("\n\n")}${where}`;
		},
	};
}

/** acme__tracker__make: a tracker in the session, or in `workspace` (a project: shared by its sessions). */
function make(here: SessionObjects["here"]) {
	return defineTool({
		name: "make",
		description:
			`Makes a todo tracker in your session, or in a place (${WORKSPACE_FROM}: a project's tracker is shared by every ` +
			`session in it), named \`name\`. Its tools are offered to you at once, and it opens beside the conversation for the people there. Answers \`{ tracker }\`. ${MAKER_NOTE}`,
		parameters: obj({ workspace: opt(WorkspaceId), name: str({ min: 1, max: 200 }) }),
		structuredOutputSchema: obj({ tracker: TrackerId }),
		execute: async ({ workspace, name }, _api, context) =>
			answered({
				tracker: await chord(async (ctx) => {
					const made = await makeAsAgents(here, workspace, TrackerKind, { name, input: {} }, ctx);
					// Shown beside the conversation to everyone viewing the session, as the agents' `open` does.
					await (await ctx.get(Shows, {})).show({ thing: made }, ctx).catch(() => null);
					return made;
				}, context),
			}),
	});
}

/** The held tracker a call acts on: the one named, else the nearest. */
function target(things: readonly Held[], tracker: string | undefined): Held {
	const held = tracker === undefined ? things.at(-1) : things.find((candidate) => candidate.thing === tracker);
	if (held === undefined) throw invalid("args", `todos: ${tracker} is not a tracker in this session; see the digest`);
	return held;
}

/** A refusal as the tool answers it: the reason, for the agent to act on. */
function refusal(error: unknown) {
	const text = error instanceof Error ? error.message : String(error);
	return { isError: true as const, output: [{ type: "text" as const, text }] };
}

const said = (text: string) => ({ output: [{ type: "text" as const, text }] });

/**
 * One direct tool per verb over the held trackers. `change` runs the method with Write as the agents have it now (the
 * reference decides at the call), and answers its words, or the refusal.
 */
function trackerTools(things: readonly Held[]): HarnessTool[] {
	const change = async <A extends { tracker?: string | undefined }>(
		args: A,
		context: Parameters<typeof chord>[1],
		run: (
			write: NonNullable<ReturnType<typeof writer>>,
			ctx: Parameters<Parameters<typeof chord>[0]>[0],
			held: Held,
		) => Promise<string>,
	) => {
		try {
			const held = target(things, args.tracker);
			return said(
				await chord(async (ctx) => {
					const write = writer(held);
					if (write === undefined) throw invalid("args", "todos: you may read this tracker but not change it");
					return run(write, ctx, held);
				}, context),
			);
		} catch (error) {
			return refusal(error);
		}
	};
	return [
		defineTool({
			name: named("list"),
			description: "Shows a tracker's items (with their ids) and decisions as they are now.",
			parameters: obj({ tracker: TrackerArg }),
			replay: "safe",
			direct: true,
			execute: async ({ tracker }, _api, _context) => {
				try {
					const read = withTicks(target(things, tracker).ref, "read");
					if (read === undefined) throw invalid("args", "todos: you may not read this tracker");
					const value = read.tracker.value;
					const decisions = renderDecisionLines(value);
					const items = renderLines(value).join("\n") || "empty";
					return said(decisions.length ? `${items}\ndecisions:\n${decisions.join("\n")}` : items);
				} catch (error) {
					return refusal(error);
				}
			},
		}),
		defineTool({
			name: named("add"),
			description:
				"Adds an item to the checklist (the planned steps of a task, before you start it). `parent` nests it under an " +
				"open top-level item (one level only). Answers the new id.",
			parameters: obj({ tracker: TrackerArg, text: str({ min: 1, max: 2000 }), parent: opt(int({ min: 1 })) }),
			direct: true,
			execute: ({ tracker, text, parent }, _api, context) =>
				change({ tracker }, context, async (write, ctx) => {
					const { id } = await write.add({ text, ...(parent === undefined ? {} : { parent }) }, ctx);
					return `added #${id}`;
				}),
		}),
		defineTool({
			name: named("split"),
			description:
				"Splits an open top-level item into child items when only part of it is done; the parent stays open until " +
				"every child is closed. Answers the new ids.",
			parameters: obj({
				tracker: TrackerArg,
				id: int({ min: 1 }),
				texts: arr(str({ min: 1, max: 2000 }), { min: 1 }),
			}),
			direct: true,
			execute: ({ tracker, id, texts }, _api, context) =>
				change({ tracker }, context, async (write, ctx) => {
					const { ids } = await write.split({ id, texts }, ctx);
					return `added ${ids.map((added) => `#${added}`).join(", ")} under #${id}`;
				}),
		}),
		defineTool({
			name: named("check"),
			description:
				"Closes an item as done. Only for work you executed and verified in this session: `evidence` says what was run " +
				"or seen, in a few words. Refused while the item has open children, or while a pending decision blocks it " +
				"(`force` with a `reason` only when the person says so).",
			parameters: obj({
				tracker: TrackerArg,
				id: int({ min: 1 }),
				evidence: str({ min: 1, max: 2000 }),
				force: opt(bool()),
				reason: opt(described(str({ max: 2000 }), "Required with `force`.")),
			}),
			direct: true,
			execute: ({ tracker, id, evidence, force, reason }, _api, context) =>
				change({ tracker }, context, async (write, ctx) => {
					await write.check(
						{
							id,
							evidence,
							...(force === undefined ? {} : { force }),
							...(reason === undefined ? {} : { reason }),
						},
						ctx,
					);
					return `checked #${id}`;
				}),
		}),
		defineTool({
			name: named("drop"),
			description:
				'Closes an item as dropped, with a `reason`. Mark optional or deferred work "(optional)" in its text ' +
				"instead. Refused while it has open children.",
			parameters: obj({ tracker: TrackerArg, id: int({ min: 1 }), reason: str({ min: 1, max: 2000 }) }),
			direct: true,
			execute: ({ tracker, id, reason }, _api, context) =>
				change({ tracker }, context, async (write, ctx) => {
					await write.drop({ id, reason }, ctx);
					return `dropped #${id}`;
				}),
		}),
		defineTool({
			name: named("reopen"),
			description: "Opens a closed item again, clearing its evidence or reason.",
			parameters: obj({ tracker: TrackerArg, id: int({ min: 1 }) }),
			direct: true,
			execute: ({ tracker, id }, _api, context) =>
				change({ tracker }, context, async (write, ctx) => {
					await write.reopen({ id }, ctx);
					return `reopened #${id}`;
				}),
		}),
		defineTool({
			name: named("note"),
			description: "Appends a note to an item (what is missing, what you found).",
			parameters: obj({ tracker: TrackerArg, id: int({ min: 1 }), text: str({ min: 1, max: 2000 }) }),
			direct: true,
			execute: ({ tracker, id, text }, _api, context) =>
				change({ tracker }, context, async (write, ctx) => {
					await write.note({ id, text }, ctx);
					return `noted #${id}`;
				}),
		}),
		defineTool({
			name: named("decide-ask"),
			description:
				"Asks the person to choose, instead of asking in chat or choosing yourself: any point where you would present " +
				"options or need a default confirmed. They answer here or on the board. Items in `blocks` cannot be checked " +
				"until it is decided. Answers the decision's number.",
			parameters: obj({
				tracker: TrackerArg,
				question: str({ min: 1, max: 2000 }),
				options: described(
					arr(DecisionOption, { min: 2, max: 8 }),
					"At least two: a short `key` (A, B) and a `label`.",
				),
				recommendation: opt(described(str(), "The option key you recommend.")),
				default: opt(described(str(), "The option key applied if the person defers.")),
				blocks: opt(described(arr(int({ min: 1 })), "Item ids that wait for the answer.")),
			}),
			direct: true,
			execute: ({ tracker, question, options, recommendation, default: byDefault, blocks }, _api, context) =>
				change({ tracker }, context, async (write, ctx, held) => {
					const ask = {
						question,
						options,
						...(recommendation === undefined ? {} : { recommendation }),
						...(byDefault === undefined ? {} : { default: byDefault }),
						...(blocks === undefined ? {} : { blocks }),
					};
					const { decision } = await write.decideAsk(ask, ctx);
					await raiseFor(held, write, decision, ask, context, ctx);
					return `asked d-${decision}; wait for the answer (it arrives as a message) and work on other items meanwhile`;
				}),
		}),
		defineTool({
			name: named("decide-resolve"),
			description:
				"Records the person's answer given in chat: `chosen` is an option key, or their words. `decidedBy` is " +
				'"user" for their answer; "agent-assumed" only when you must proceed without one (it stays flagged as ' +
				'unconfirmed); "default-applied" only for the decision\'s default.',
			parameters: obj({
				tracker: TrackerArg,
				decision: int({ min: 1 }),
				chosen: str({ min: 1, max: 2000 }),
				decidedBy: described(str(), 'One of "user", "agent-assumed", "default-applied".'),
				rationale: opt(str({ max: 2000 })),
			}),
			direct: true,
			execute: ({ tracker, decision, chosen, decidedBy, rationale }, _api, context) =>
				change({ tracker }, context, async (write, ctx, held) => {
					if (decidedBy !== "user" && decidedBy !== "agent-assumed" && decidedBy !== "default-applied")
						throw invalid("args", 'todos: decidedBy must be "user", "agent-assumed" or "default-applied"');
					const request = requestOf(held, decision);
					await write.decideResolve(
						{ decision, chosen, decidedBy, ...(rationale === undefined ? {} : { rationale }) },
						ctx,
					);
					await closeRequest(held, request, ctx);
					return `recorded d-${decision}: ${chosen}`;
				}),
		}),
		defineTool({
			name: named("decide-supersede"),
			description:
				"Replaces a decided or pending decision with a new question; the old one stays as superseded and what it " +
				"blocked stays blocked unless `blocks` says otherwise. Answers the new decision's number.",
			parameters: obj({
				tracker: TrackerArg,
				decision: int({ min: 1 }),
				question: str({ min: 1, max: 2000 }),
				options: arr(DecisionOption, { min: 2, max: 8 }),
				recommendation: opt(str()),
				default: opt(str()),
				blocks: opt(arr(int({ min: 1 }))),
			}),
			direct: true,
			execute: (
				{ tracker, decision, question, options, recommendation, default: byDefault, blocks },
				_api,
				context,
			) =>
				change({ tracker }, context, async (write, ctx, held) => {
					const request = requestOf(held, decision);
					const ask = {
						question,
						options,
						...(recommendation === undefined ? {} : { recommendation }),
						...(byDefault === undefined ? {} : { default: byDefault }),
						...(blocks === undefined ? {} : { blocks }),
					};
					const next = await write.decideSupersede({ decision, ...ask }, ctx);
					await closeRequest(held, request, ctx);
					// The new decision inherits what the old one blocked unless `blocks` says otherwise.
					const inherited = blocks ?? decisionOf(held, decision)?.blocks ?? [];
					await raiseFor(held, write, next.decision, { ...ask, blocks: inherited }, context, ctx);
					return `d-${decision} superseded by d-${next.decision}`;
				}),
		}),
		defineTool({
			name: named("decide-withdraw"),
			description: "Withdraws a pending decision that no longer matters, with a `reason`.",
			parameters: obj({ tracker: TrackerArg, decision: int({ min: 1 }), reason: str({ min: 1, max: 2000 }) }),
			direct: true,
			execute: ({ tracker, decision, reason }, _api, context) =>
				change({ tracker }, context, async (write, ctx, held) => {
					const request = requestOf(held, decision);
					await write.decideWithdraw({ decision, reason }, ctx);
					await closeRequest(held, request, ctx);
					return `withdrew d-${decision}`;
				}),
		}),
	];
}

/** The held tracker's reference with Write now, else `undefined` (a grant taken back is refused at the call). */
function writer(held: Held) {
	return withTicks(held.ref, "write");
}

/** The decision `id` of the held tracker as it is now. */
function decisionOf(held: Held, id: number): Decision | undefined {
	return withTicks(held.ref, "read")?.tracker.value.decisions.find((decision) => decision.id === id);
}

/** The request that asks a person about decision `id`, if the agent raised one. */
function requestOf(held: Held, id: number): string | undefined {
	return decisionOf(held, id)?.request;
}

/**
 * Raises the request that shows decision `decision` as a card under the call and in the Inbox, and records it on the
 * decision. Best effort: without it the board still asks.
 */
async function raiseFor(
	held: Held,
	write: NonNullable<ReturnType<typeof writer>>,
	decision: number,
	ask: {
		question: string;
		options: readonly DecisionOptionValue[];
		recommendation?: string;
		default?: string;
		blocks?: readonly number[];
	},
	context: Parameters<typeof chord>[1],
	ctx: Parameters<Parameters<typeof chord>[0]>[0],
): Promise<void> {
	try {
		const receipt = await raiseAsAgents(
			DecisionRequest,
			{
				input: {
					workspace: held.workspace,
					tracker: held.thing,
					name: held.ref.name.value,
					decision,
					question: ask.question,
					options: ask.options.map((option) => ({ ...option })),
					...(ask.recommendation === undefined ? {} : { recommendation: ask.recommendation }),
					...(ask.default === undefined ? {} : { default: ask.default }),
					blocks: [...(ask.blocks ?? [])],
				},
				why: "The agent needs your decision to continue.",
			},
			context,
		);
		await write.decideLink({ decision, request: receipt.request }, ctx);
	} catch {
		// The decision stands on the board without a card.
	}
}

/** Closes the request that asked about a decision answered, replaced or withdrawn another way. */
async function closeRequest(held: Held, request: string | undefined, ctx: Parameters<Parameters<typeof chord>[0]>[0]) {
	if (request === undefined) return;
	try {
		await (await ctx.get(SessionRequestWrites, { session: sessionOf(held.workspace) })).withdraw(
			{ request: request as RequestId },
			ctx,
		);
	} catch {
		// Already settled: nothing to close.
	}
}
