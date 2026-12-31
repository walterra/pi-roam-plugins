// Node-only setup for the approval form's browser case: a real session, a run approval and an agent-raised request.
import { BACKGROUND_CONTEXT as context, type PersonId, sessionOf, Workspace } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer } from "@earendil-works/pi-roam/v1/testing";
import { type Approval, type RunId, RunKind } from "../contract.ts";
import { ApprovalRequest } from "../requests.ts";

export async function makeApprovalRequest({
	workspace,
	run,
	person,
	name,
	question,
	raised = false,
}: {
	readonly workspace: import("@earendil-works/pi-roam/v1").WorkspaceId;
	readonly run: RunId;
	readonly person: PersonId;
	readonly name: string;
	readonly question: string;
	readonly raised?: boolean;
}) {
	const server = caseServer();
	const { session } = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person } as const;
		const { workspace: sessionWorkspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace, name: "Approval agent", input: { model: null, location: null }, by },
			ctx,
		);
		const place = await ctx.get(Workspace, { workspace: sessionWorkspace });
		await place.setRole!({ party: { kind: "agent", session: sessionOf(sessionWorkspace) }, role: "editor" }, ctx);
		if (raised) {
			const team = await ctx.get(Workspace, { workspace });
			await team.setRole!({ party: { kind: "agent", session: sessionOf(sessionWorkspace) }, role: "editor" }, ctx);
		}
		return { session: sessionOf(sessionWorkspace) };
	}, context);
	const { approval } = await server.host.root(
		async (ctx): Promise<{ approval: Approval }> => {
			const ref = await ctx.get(RunKind.contract, { workspace, thing: run });
			return ref.request_approval!({ kind: "execute", nodeId: "a", question, now: 1 }, ctx);
		},
		context,
		{ principal: raised ? { kind: "worker", session } : { kind: "person", person, name } },
	);
	const request = await agentAsks(
		server.host,
		session,
		ApprovalRequest,
		{ input: { run, approval: approval.id, question: approval.question }, why: question },
		context,
	);
	if (raised) {
		await server.host.root(
			async (ctx) => {
				const ref = await ctx.get(RunKind.contract, { workspace, thing: run });
				await ref.record_approval_request!({ approval: approval.id, request }, ctx);
			},
			context,
			{ principal: { kind: "worker", session } },
		);
	}
	return { session, request, approval: raised ? { ...approval, raisedRequest: request } : approval };
}
