// Server-side GitHub operations. The existing run/approval schemas are untouched: a new operation row binds the
// exact PR request to the existing person approval and raised request. Only this server facet can call gh/git.
import { randomUUID } from "node:crypto";
import {
	type Admission,
	allow,
	type Ctx,
	constant,
	type FacetHost,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	ThingPlace,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";
import {
	assertGitHubPRRequest,
	assertGitHubRepository,
	gitHubBackend,
	githubApprovalQuestion,
	safeGitHubError,
} from "./github-backend.ts";
import {
	type GitHubOperation,
	GitHubOperationRows,
	GitHubOperationStore,
	GitHubOperations,
	type GitHubPRRequest,
} from "./github-contract.ts";
import { type Approval, type RunId, RunKind, type RunValue } from "./model.ts";

type Context = Ctx<PiRoamPrincipal>;
type Caller = ReturnType<typeof callerOfPrincipal>;
const OPEN: Admission<Record<string, never>> = allow({});

function agentSession(caller: Caller): string {
	if (caller.kind !== "agent" || caller.session === undefined)
		throw forbidden("github: only the requesting agent can perform this operation");
	return caller.session;
}

function refusal(message: string): never {
	throw invalid("args", `github: ${message}`);
}

async function readRun(run: RunId, ctx: Context): Promise<RunValue> {
	const place = await ctx.get(ThingPlace, { thing: run });
	const held = await ctx.get(RunKind.contract, { workspace: place.workspace.value, thing: run });
	const value = held.run?.value;
	if (value === undefined) refusal("the run is not readable");
	return value;
}

function currentNode(run: RunValue, id: string) {
	return run.versions.find((version) => version.version === run.currentVersion)?.nodes.find((node) => node.id === id);
}

function validateRunData(run: RunValue, data: GitHubPRRequest): void {
	assertGitHubPRRequest(data);
	if (
		run.source?.kind !== "github_issue" ||
		run.source.repository !== data.repository ||
		run.source.issue !== data.issue
	)
		refusal("the PR request does not match the run's GitHub issue source");
	const node = currentNode(run, data.nodeId);
	if (node === undefined || node.kind !== "pr" || node.gate !== "human")
		refusal("the approval node must be a current human-gated PR node");
	const artifact = run.artifacts.find((candidate) => candidate.id === data.patchArtifact);
	if (
		artifact === undefined ||
		artifact.kind !== "patch" ||
		artifact.content === undefined ||
		artifact.version !== run.currentVersion
	)
		refusal("the approved patch artifact does not exist in the current graph version");
	const sourceNode = currentNode(run, artifact.nodeId);
	if (
		sourceNode === undefined ||
		(sourceNode.kind !== "implement" && sourceNode.kind !== "test") ||
		!run.attempts.some(
			(attempt) =>
				attempt.id === artifact.attempt &&
				attempt.nodeId === artifact.nodeId &&
				attempt.version === run.currentVersion &&
				attempt.status === "succeeded",
		)
	)
		refusal(
			"the approved patch artifact is not a succeeded implementation/test artifact in the current graph version",
		);
}

function approvalFor(run: RunValue, operation: GitHubOperation, approvalId: number, session: string): Approval {
	const approval = run.approvals.find((candidate) => candidate.id === approvalId);
	if (approval === undefined) refusal(`approval ${approvalId} not found`);
	if (
		approval.kind !== "execute" ||
		approval.nodeId !== operation.data.nodeId ||
		approval.version !== run.currentVersion ||
		approval.requestedBy.kind !== "agent" ||
		approval.requestedBy.session !== session ||
		approval.question !== githubApprovalQuestion(operation.id, operation.data)
	)
		refusal("the approval does not match this exact GitHub operation");
	return approval;
}

function requirePendingBinding(run: RunValue, operation: GitHubOperation, session: string): Approval {
	if (operation.approval === undefined || operation.request === undefined)
		refusal("the GitHub operation is not bound to an approval");
	const approval = approvalFor(run, operation, operation.approval, session);
	if (
		approval.status !== "pending" ||
		approval.raisedRequest !== operation.request ||
		(approval.request !== undefined && approval.request !== operation.request)
	)
		refusal("the GitHub operation approval is not pending with the same request receipt");
	return approval;
}

function requireApprovedBinding(run: RunValue, operation: GitHubOperation, session: string): Approval {
	if (operation.approval === undefined || operation.request === undefined)
		refusal("the GitHub operation is not bound to an approval");
	const approval = approvalFor(run, operation, operation.approval, session);
	if (
		approval.status !== "approved" ||
		approval.decidedBy?.kind !== "person" ||
		approval.request !== operation.request ||
		approval.raisedRequest !== operation.request
	)
		refusal("the person has not approved this exact GitHub operation and request");
	return approval;
}

export function serveGitHubOperations(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(GitHubOperationStore, (_params, self) => {
		const rows = self.table(GitHubOperationRows);
		return {
			get: async ({ id }, ctx) => self.tx(async (tx) => (await tx.get(rows, { id }))?.value ?? null, ctx),
			put: async (operation, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { id: operation.id, value: operation });
					return {};
				}, ctx),
		};
	});
	host.serve(
		GitHubOperations,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const store = self.get(GitHubOperationStore, {});
			const backend = gitHubBackend();
			const get = async (id: string, ctx: Context): Promise<GitHubOperation | null> => store.get({ id }, ctx);
			const put = async (operation: GitHubOperation, ctx: Context): Promise<void> => {
				await store.put(operation, ctx);
			};
			return {
				list_issues: async ({ repository, state, limit }, _ctx) => {
					assertGitHubRepository(repository);
					return {
						issues: await backend.listIssues({
							repository,
							...(state === undefined ? {} : { state }),
							...(limit === undefined ? {} : { limit }),
						}),
					};
				},
				get_issue: async ({ repository, issue }, _ctx) => {
					assertGitHubRepository(repository);
					return backend.getIssue({ repository, issue });
				},
				create: async ({ run: runId, data }, ctx) => {
					const session = agentSession(caller);
					const run = await readRun(runId, ctx);
					validateRunData(run, data);
					const id = randomUUID();
					const now = Date.now();
					const operation: GitHubOperation = {
						id,
						run: runId,
						requestedBy: { kind: "agent", session },
						data,
						status: "draft",
						createdAt: now,
						updatedAt: now,
					};
					await put(operation, ctx);
					return { operation: id };
				},
				bind: async ({ operation: id, approval: approvalId, request }, ctx) => {
					const session = agentSession(caller);
					const operation = await get(id, ctx);
					if (operation == null) refusal(`operation ${id} not found`);
					if (operation.status !== "draft" || operation.requestedBy.session !== session)
						refusal("only the requesting agent can bind this draft operation");
					const run = await readRun(operation.run, ctx);
					requirePendingBinding(run, { ...operation, approval: approvalId, request }, session);
					await put(
						{ ...operation, approval: approvalId, request, status: "pending", updatedAt: Date.now() },
						ctx,
					);
					return {};
				},
				execute: async ({ operation: id, attempt: attemptId }, ctx) => {
					const session = agentSession(caller);
					const operation = await get(id, ctx);
					if (operation == null) refusal(`operation ${id} not found`);
					if (operation.requestedBy.session !== session)
						refusal("only the requesting agent can execute this operation");
					if (operation.status === "created" && operation.attempt === attemptId && operation.pr !== undefined)
						return operation.pr;
					if (operation.status === "created")
						refusal("this operation already created a PR for a different attempt");
					if (operation.approval === undefined || operation.request === undefined)
						refusal("the GitHub operation is not bound to an approval");
					const run = await readRun(operation.run, ctx);
					requireApprovedBinding(run, operation, session);
					const attempt = run.attempts.find((candidate) => candidate.id === attemptId);
					if (
						attempt === undefined ||
						attempt.nodeId !== operation.data.nodeId ||
						attempt.version !== run.currentVersion ||
						(attempt.status !== "running" && attempt.status !== "succeeded")
					)
						refusal("the PR attempt does not belong to the approved node and graph version");
					if (attempt.status === "succeeded") {
						const artifact = run.artifacts.find(
							(candidate) =>
								candidate.attempt === attemptId &&
								candidate.kind === "url" &&
								candidate.uri === operation.pr?.url,
						);
						if (artifact !== undefined && operation.pr !== undefined) return operation.pr;
						refusal("the PR attempt already finished without this operation's artifact");
					}
					const patch = run.artifacts.find((candidate) => candidate.id === operation.data.patchArtifact)?.content;
					if (patch === undefined) refusal("the approved patch artifact is unavailable");
					try {
						const pr = await backend.createPR({ ...operation.data, patch });
						await put(
							{
								...operation,
								status: "created",
								attempt: attemptId,
								pr,
								error: undefined,
								updatedAt: Date.now(),
							},
							ctx,
						);
						return pr;
					} catch (error) {
						await put(
							{
								...operation,
								status: "failed",
								attempt: attemptId,
								error: safeGitHubError(error),
								updatedAt: Date.now(),
							},
							ctx,
						);
						throw error;
					}
				},
				status: async ({ operation: id }, ctx) => {
					const operation = await get(id, ctx);
					if (operation == null) refusal(`operation ${id} not found`);
					if (caller.kind === "agent" && operation.requestedBy.session !== caller.session)
						refusal("you cannot read this GitHub operation");
					return operation;
				},
			};
		},
		{ admit: () => constant(OPEN) },
	);
}
