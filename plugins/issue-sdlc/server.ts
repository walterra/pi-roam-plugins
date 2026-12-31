// Server facet: one durable value per run and transactional methods over the pure engine.
import {
	defineFacet,
	invalid,
	Request,
	type RequestId,
	type SessionId,
	SessionRequests,
} from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	adaptGraph,
	blockNode,
	cancelRun,
	claimNode,
	createRun,
	emptyRun,
	finishAttempt,
	linkApprovalRequest,
	readyNodes,
	recordApprovalRequest,
	replayDeadLetter,
	requestApproval,
	resolveApproval,
	tickRun,
	unblockNode,
	WorkflowError,
} from "./engine.ts";
import type { Actor, Approval } from "./model.ts";
import { RunKind, RunValue } from "./model.ts";
import { issueSdlcPlugin } from "./plugin.ts";
import { ApprovalRequest } from "./requests.ts";

const Value = issueSdlcPlugin.thingValue(RunKind, "state", {
	version: 2,
	schema: RunValue,
	empty: emptyRun(),
	// Version 1 predates `Approval.raisedRequest`; the optional field needs no data rewrite.
	migrate: (old) => old as RunValue,
});

function actorOf(caller: {
	readonly kind: "person" | "agent" | "worker" | "server";
	readonly person?: string;
	readonly session?: string;
}): Actor {
	if (caller.kind === "person")
		return { kind: "person", ...(caller.person === undefined ? {} : { person: caller.person }) };
	if (caller.kind === "agent" || caller.kind === "worker")
		return { kind: "agent", ...(caller.session === undefined ? {} : { session: caller.session }) };
	return { kind: "server" };
}

function record(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}

function requestInputMatches(input: unknown, run: string, approval: Approval): boolean {
	const data = record(input);
	return (
		data?.run === run &&
		data.approval === approval.id &&
		data.question === approval.question &&
		data.graph === approval.graph
	);
}

function answeredPerson(
	entry: unknown,
	approval: Approval,
	decision: "approved" | "rejected" | "withdrawn",
	reason: string | undefined,
): string | undefined {
	const entryRecord = record(entry);
	const answer = record(entryRecord?.answer);
	const person = entryRecord?.person;
	return typeof person === "string" &&
		answer?.approval === approval.id &&
		answer.decision === decision &&
		answer.reason === reason
		? person
		: undefined;
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [ApprovalRequest]);
	thingServer(host, RunKind, {
		values: [Value],
		implement: ({ thing, caller, self }) => {
			const value = Value.at(self, thing);
			const actor = actorOf(caller);
			const current = () => value.value.value;
			type RunContext = Parameters<typeof value.update>[1];
			const readRequest = async (ctx: RunContext, request: string) => {
				const held = await ctx.get(Request, { request: request as RequestId });
				return held.read!({}, ctx);
			};
			const verifyRequest = async (
				ctx: RunContext,
				request: string,
				approval: Approval,
				decision: "approved" | "rejected" | "withdrawn",
				reason: string | undefined,
				actor: Actor,
			): Promise<string> => {
				if (actor.kind !== "person" || actor.person === undefined)
					throw invalid("args", "sdlc: only a person can resolve an approval");
				const view = await readRequest(ctx, request);
				if (view.type !== ApprovalRequest.name || !requestInputMatches(view.input, thing, approval))
					throw invalid("args", "sdlc: approval request does not match this run approval");
				if (view.outcome?.kind !== "resolved")
					throw invalid("args", "sdlc: a person must answer the approval request first");
				const person = (view.outcome.answers ?? [])
					.map((entry) => answeredPerson(entry, approval, decision, reason))
					.find((candidate) => candidate !== undefined);
				if (person === undefined || person !== actor.person)
					throw invalid("args", "sdlc: the person's answer does not match this approval decision");
				return person;
			};
			const change = <T>(
				fn: (run: RunValue) => T,
				ctx: Parameters<typeof value.update>[1],
				at = Date.now(),
			): Promise<T> => {
				let result!: T;
				return value
					.update((run) => {
						try {
							result = fn(run);
							run.updatedAt = at;
							return run;
						} catch (error) {
							if (error instanceof WorkflowError) throw invalid("args", error.message);
							throw error;
						}
					}, ctx)
					.then(() => result);
			};
			return {
				run: () => value.value,
				ready: async ({ now }) => readyNodes(current(), now),
				claim: ({ nodeId, now, subagent }, ctx) => {
					const at = now ?? Date.now();
					return change(
						(run) => {
							const claimed = claimNode(run, nodeId, actor, at, subagent);
							return { attempt: claimed.attempt, node: claimed.node };
						},
						ctx,
						at,
					);
				},
				finish: ({ attempt, outcome, now, error, artifact }, ctx) => {
					const at = now ?? Date.now();
					return change(
						(run) => {
							finishAttempt(run, attempt, outcome, actor, at, error, artifact);
							return {};
						},
						ctx,
						at,
					);
				},
				adapt: ({ nodes, reason, now }, ctx) => {
					const at = now ?? Date.now();
					return change((run) => ({ version: adaptGraph(run, nodes, reason, actor, at) }), ctx, at);
				},
				block: ({ nodeId, reason, now }, ctx) => {
					const at = now ?? Date.now();
					return change((run) => ({ blocker: blockNode(run, nodeId, reason, actor, at) }), ctx, at);
				},
				unblock: ({ nodeId, now }, ctx) => {
					const at = now ?? Date.now();
					return change(
						(run) => {
							unblockNode(run, nodeId, actor, at);
							return {};
						},
						ctx,
						at,
					);
				},
				request_approval: ({ kind, nodeId, question, graph, now }, ctx) => {
					const at = now ?? Date.now();
					return change(
						(run) => ({ approval: requestApproval(run, kind, nodeId, question, actor, at, graph) }),
						ctx,
						at,
					);
				},
				record_approval_request: async ({ approval, request }, ctx) => {
					if (actor.kind !== "agent" || actor.session === undefined)
						throw invalid("args", "sdlc: only the requesting agent can record a request receipt");
					const target = current().approvals.find((candidate) => candidate.id === approval);
					if (target === undefined) throw invalid("args", `sdlc: approval ${approval} not found`);
					// Workers can read their own session's request status, not person-only request cards.
					// The full input and answer are revalidated by resolve_approval as the answering person.
					const view = await (await ctx.get(SessionRequests, { session: actor.session as SessionId })).read(
						{ request: request as RequestId },
						ctx,
					);
					if (view.type !== ApprovalRequest.name)
						throw invalid("args", "sdlc: approval request does not match this run approval");
					return change((run) => {
						recordApprovalRequest(run, approval, request, actor, Date.now());
						return {};
					}, ctx);
				},
				resolve_approval: async ({ approval, decision, reason, request, now }, ctx) => {
					if (actor.kind !== "person" || actor.person === undefined)
						throw invalid("args", "sdlc: only a person can resolve an approval");
					const at = now ?? Date.now();
					const target = current().approvals.find((candidate) => candidate.id === approval);
					if (target === undefined) throw invalid("args", `sdlc: approval ${approval} not found`);
					const decisionActor: Actor = { kind: "person", person: actor.person };
					let expectedRequest: string | undefined;
					if (request !== undefined) {
						if (target.request !== undefined && request !== target.request)
							throw invalid("args", "sdlc: the linked approval request id is required");
						if (target.raisedRequest !== undefined && request !== target.raisedRequest)
							throw invalid("args", "sdlc: the raised approval request id is required");
						await verifyRequest(ctx, request, target, decision, reason, actor);
						expectedRequest = request;
					} else if (target.request !== undefined || target.raisedRequest !== undefined) {
						throw invalid("args", "sdlc: the raised approval request id is required");
					}
					return change(
						(run) => {
							const currentApproval = run.approvals.find((candidate) => candidate.id === approval);
							if (expectedRequest !== undefined) {
								if (currentApproval?.request !== undefined && currentApproval.request !== expectedRequest)
									throw new WorkflowError("approval request binding changed");
								if (
									currentApproval?.raisedRequest !== undefined &&
									currentApproval.raisedRequest !== expectedRequest
								)
									throw new WorkflowError("approval request binding changed");
								if (currentApproval?.request === undefined)
									linkApprovalRequest(run, approval, expectedRequest, actor, at);
							}
							resolveApproval(run, approval, decision, decisionActor, at, reason);
							return {};
						},
						ctx,
						at,
					);
				},
				link_approval_request: async ({ approval, request }, ctx) => {
					if (actor.kind !== "person" || actor.person === undefined)
						throw invalid("args", "sdlc: only a person can link an approval request");
					const target = current().approvals.find((candidate) => candidate.id === approval);
					if (target === undefined) throw invalid("args", `sdlc: approval ${approval} not found`);
					const view = await readRequest(ctx, request);
					if (view.type !== ApprovalRequest.name || !requestInputMatches(view.input, thing, target))
						throw invalid("args", "sdlc: approval request does not match this run approval");
					return change((run) => {
						linkApprovalRequest(run, approval, request, actor, Date.now());
						return {};
					}, ctx);
				},
				replay: ({ deadLetter, now }, ctx) => {
					const at = now ?? Date.now();
					return change(
						(run) => {
							replayDeadLetter(run, deadLetter, actor, at);
							return {};
						},
						ctx,
						at,
					);
				},
				cancel: ({ nodeId, now }, ctx) => {
					if (
						nodeId === undefined &&
						(actor.kind !== "person" || actor.person === undefined || actor.person.length === 0)
					)
						throw invalid("args", "sdlc: cancelling a whole run requires a person");
					const at = now ?? Date.now();
					return change(
						(run) => {
							cancelRun(run, nodeId, actor, at);
							return {};
						},
						ctx,
						at,
					);
				},
				tick: ({ now }, ctx) => {
					const at = now ?? Date.now();
					return change((run) => ({ expired: tickRun(run, actor, at) }), ctx, at);
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Value.start(thing, createRun(input, Date.now()), ctx);
		},
	});
});
