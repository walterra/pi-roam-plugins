// The tracker kind on the server: its value, one per tracker (the base stores, versions and retires it with the
// tracker), and the methods that change it through `rules.ts` in the value's transaction. The things layer admits;
// nothing here checks a caller, which is read only to tell a person's change (on the board) from an agent's.

import {
	callerKeyOf,
	defineFacet,
	invalid,
	Request,
	type RequestId,
	type SessionId,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	Gives,
	ServerRuntime,
	serveRequestTypes,
	serveSelections,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { AllTrackers, DecisionRequest, TrackerKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { EMPTY_TRACKER, type Tracker, TrackerValue } from "./model.ts";
import { todosPlugin } from "./plugin.ts";
import {
	type AskParams,
	applyOp,
	askDecision,
	type OpParams,
	resolveDecision,
	supersedeDecision,
	withdrawDecision,
} from "./rules.ts";
import { tell } from "./sends.ts";

/** Every tracker's value: empty until its first change. */
const Value = todosPlugin.thingValue(TrackerKind, "list", {
	// Version 1 until a release: the value is renamed instead of versioned while the shape settles (a shipped plugin
	// bumps the version with a migration, pi:data).
	version: 1,
	schema: TrackerValue,
	empty: EMPTY_TRACKER,
});

/** A rule's refusal: English for the agent and the log, the same words for a person. */
function refusal(error: string) {
	return invalid("args", `todos: ${error}`, { message: messages.message("refused", error) });
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [DecisionRequest]);
	serveSelections(host, [AllTrackers]);
	thingServer(host, TrackerKind, {
		values: [Value],
		implement: ({ thing, workspace, caller, self }) => {
			const value = Value.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			const given = self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
			/** The tracker's name as the caller sees it (its id until that is known). */
			const nameOf = async (ctx: Parameters<typeof value.update>[1]) =>
				(await until(given, () => true, ctx))[thing]?.name ?? thing;
			/** Tells `session`'s agent what the calling person said; no error when it can't be (see `tell`). */
			const say = async (
				session: SessionId | undefined,
				tag: "tracker-comment" | "tracker-answer",
				about: string,
				text: string,
				requestId: string,
				ctx: Parameters<typeof value.update>[1],
			) => {
				if (session === undefined) return;
				await tell(
					runtime.value.host,
					session,
					tag,
					{ tracker: thing, name: await nameOf(ctx), about, text },
					`${thing}:${requestId}`,
					ctx,
				);
			};
			const person = caller.kind === "person";
			/** Runs `fn` on the tracker in one transaction; its error text refuses the change and keeps nothing. */
			const change = (fn: (tracker: Tracker) => string | undefined, ctx: Parameters<typeof value.update>[1]) => {
				const now = Date.now();
				return value.update((tracker) => {
					const error = fn(tracker);
					if (error !== undefined) throw refusal(error);
					tracker.updatedAt = now;
					return tracker;
				}, ctx);
			};
			const op = (params: OpParams): OpParams => (person ? { ...params, by: "user" } : params);
			return {
				tracker: () => value.value,
				add: async ({ text, parent }, ctx) => {
					let id = 0;
					await change((tracker) => {
						id = tracker.nextId;
						return applyOp(tracker, op({ op: "add", text, ...(parent === undefined ? {} : { parent }) }));
					}, ctx);
					return { id };
				},
				split: async ({ id, texts }, ctx) => {
					let first = 0;
					await change((tracker) => {
						first = tracker.nextId;
						return applyOp(tracker, op({ op: "split", id, texts }));
					}, ctx);
					return { ids: texts.map((_, index) => first + index) };
				},
				check: ({ id, evidence, force, reason }, ctx) =>
					change(
						(tracker) =>
							// A person is the authority on pending decisions: a tick on the board never waits for one.
							applyOp(
								tracker,
								person
									? {
											op: "check",
											id,
											evidence: evidence ?? "ticked by a person on the board",
											force: true,
											reason: reason ?? "a person ticked it on the board",
										}
									: {
											op: "check",
											id,
											...(evidence === undefined ? {} : { evidence }),
											...(force === undefined ? {} : { force }),
											...(reason === undefined ? {} : { reason }),
										},
							),
						ctx,
					).then(() => null),
				drop: ({ id, reason }, ctx) =>
					change((tracker) => applyOp(tracker, { op: "drop", id, reason }), ctx).then(() => null),
				reopen: ({ id }, ctx) => change((tracker) => applyOp(tracker, { op: "reopen", id }), ctx).then(() => null),
				note: ({ id, text }, ctx) =>
					change(
						(tracker) => applyOp(tracker, { op: "note", id, text: person ? `[user] ${text}` : text }),
						ctx,
					).then(() => null),
				comment: async ({ id, text, session }, ctx) => {
					if (!person) throw invalid("args", "todos: only a person comments; agents use note");
					let about = `#${id}`;
					await change((tracker) => {
						const item = tracker.items.find((candidate) => candidate.id === id);
						if (item !== undefined) about = `#${id} ${item.text}`;
						return applyOp(tracker, { op: "note", id, text: `[user] ${text}` });
					}, ctx);
					await say(session, "tracker-comment", about, text, `comment:${id}:${Date.now()}`, ctx);
					return null;
				},
				decideAsk: async (ask, ctx) => {
					let decision = 0;
					await change((tracker) => {
						decision = tracker.nextDecisionId;
						return askDecision(tracker, asked(ask));
					}, ctx);
					return { decision };
				},
				decideResolve: async ({ decision, chosen, decidedBy, rationale, session }, ctx) => {
					const now = Date.now();
					let about = `d-${decision}`;
					let request: string | undefined;
					await change((tracker) => {
						const asked = tracker.decisions.find((candidate) => candidate.id === decision);
						if (asked !== undefined) {
							about = `d-${decision} ${asked.question}`;
							if (asked.status === "pending") request = asked.request;
						}
						return resolveDecision(tracker, {
							id: decision,
							chosen,
							// A person's answer is the person's; an agent says who decided (recorded as chat).
							decidedBy: person ? "user" : decidedBy,
							decidedVia: person ? "web-ui" : "chat",
							...(rationale === undefined ? {} : { rationale }),
							now,
						});
					}, ctx);
					if (!person) return null;
					// The request that asked the person settles with their answer, so it leaves the Inbox and its settlement
					// wakes the agent that asked (whichever surface the person answered on). With none to settle, the
					// agent is told in the person's words instead.
					if (request !== undefined && (await settle(request as RequestId, decision, chosen, ctx))) return null;
					await say(session, "tracker-answer", about, chosen, `answer:${decision}:${now}`, ctx);
					return null;
				},
				decideLink: ({ decision, request }, ctx) =>
					change((tracker) => {
						const asked = tracker.decisions.find((candidate) => candidate.id === decision);
						if (asked === undefined) return `decision d-${decision} not found`;
						asked.request = request;
						return undefined;
					}, ctx).then(() => null),
				decideSupersede: async ({ decision: old, ...ask }, ctx) => {
					let decision = 0;
					await change((tracker) => {
						decision = tracker.nextDecisionId;
						return supersedeDecision(tracker, { ...asked(ask), id: old });
					}, ctx);
					return { decision };
				},
				decideWithdraw: ({ decision, reason }, ctx) =>
					change((tracker) => withdrawDecision(tracker, { id: decision, reason }), ctx).then(() => null),
			};
		},
	});
});

/**
 * Answers request `request` (a decision's) as the calling person; whether it settled with it. False for a request that
 * is gone, settled or not theirs to answer: the board's answer stands either way.
 */
async function settle(
	request: RequestId,
	decision: number,
	chosen: string,
	ctx: Parameters<typeof tell>[5],
): Promise<boolean> {
	try {
		const held = await ctx.get(Request, { request });
		if (held.answer === undefined) return false;
		await held.answer({ answer: { decision, chosen } }, ctx);
		return true;
	} catch {
		return false;
	}
}

/** A method's ask as the rules take it (absent fields stay absent). */
function asked(ask: {
	question: string;
	options: AskParams["options"];
	recommendation?: string | undefined;
	default?: string | undefined;
	blocks?: number[] | undefined;
}): AskParams {
	return {
		question: ask.question,
		options: ask.options,
		...(ask.recommendation === undefined ? {} : { recommendation: ask.recommendation }),
		...(ask.default === undefined ? {} : { default: ask.default }),
		...(ask.blocks === undefined ? {} : { blocks: ask.blocks }),
	};
}
