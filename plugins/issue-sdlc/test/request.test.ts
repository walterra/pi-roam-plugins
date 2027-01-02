import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	sessionOf,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, owner, person, refused, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { type Node, type RunId, RunKind } from "../contract.ts";
import { ApprovalRequest } from "../requests.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const input = {
	name: "request integration",
	nodes: [{ id: "a", kind: "custom", title: "A", dependsOn: [] }],
};

let t: TestServer;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
});
afterEach(() => t.close(context));

async function makeFixture() {
	const by = await owner(t, context);
	const { workspace, session, run } = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const author = { kind: "person", person: by.person } as const;
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: pi,
				name: "Agent",
				input: { model: null, location: null },
				by: author,
			},
			ctx,
		);
		const session = sessionOf(workspace);
		const place = await ctx.get(Workspace, { workspace });
		await place.setRole!({ party: { kind: "agent", session }, role: "editor" }, ctx);
		const { thing } = await things.make({ kind: RunKind.name, name: "run", workspace, input, by: author }, ctx);
		return { workspace, session, run: thing as RunId };
	}, context);
	const ann = await person(t, { name: "Ann", in: [workspace], role: "editor" }, context);
	const bob = await person(t, { name: "Bob", in: [workspace], role: "editor" }, context);
	return { workspace, session, run, worker: { kind: "worker", session } as const, ann, bob };
}

type Fixture = Awaited<ReturnType<typeof makeFixture>>;

async function raiseApproval({ workspace, run, session }: Fixture, question: string, graph?: Node[]) {
	const worker = { kind: "worker", session } as const;
	let request = "" as RequestId;
	const approval = await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(RunKind.contract, { workspace, thing: run });
			const { approval } = await ref.request_approval!(
				{
					kind: graph === undefined ? "execute" : "graph",
					nodeId: graph === undefined ? "a" : undefined,
					question,
					graph,
					now: 1,
				},
				ctx,
			);
			request = await agentAsks(
				t.host,
				session,
				ApprovalRequest,
				{
					input: {
						run,
						approval: approval.id,
						question: approval.question,
						...(approval.graph === undefined ? {} : { graph: approval.graph }),
					},
					why: question,
				},
				context,
			);
			await ref.record_approval_request!({ approval: approval.id, request }, ctx);
			return { ...approval, raisedRequest: request };
		},
		context,
		{ principal: worker },
	);
	return { approval, request };
}

async function answerRequest(
	request: RequestId,
	who: PiRoamPrincipal,
	approval: number,
	decision: "approved" | "rejected" | "withdrawn",
	reason?: string,
) {
	await t.host.root(
		async (ctx) => {
			const held = await ctx.get(Request, { request });
			await held.answer!(
				{
					answer: { approval, decision, ...(reason === undefined ? {} : { reason }) },
				},
				ctx,
			);
		},
		context,
		{ principal: who },
	);
}

async function resolveApproval(
	{ workspace, run }: Fixture,
	who: PiRoamPrincipal,
	approval: number,
	request: RequestId | undefined,
	decision: "approved" | "rejected" | "withdrawn",
	reason?: string,
) {
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(RunKind.contract, { workspace, thing: run });
			await ref.resolve_approval!(
				{
					approval,
					decision,
					...(request === undefined ? {} : { request }),
					...(reason === undefined ? {} : { reason }),
					now: 3,
				},
				ctx,
			);
			const watching = await ref.run?.watch(ctx);
			watching?.start(async () => {});
			return ref.run?.value.approvals.find((candidate) => candidate.id === approval);
		},
		context,
		{ principal: who },
	);
}

async function linkApproval({ workspace, run }: Fixture, who: PiRoamPrincipal, approval: number, request: RequestId) {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(RunKind.contract, { workspace, thing: run });
			await ref.link_approval_request!({ approval, request }, ctx);
		},
		context,
		{ principal: who },
	);
}

it("lets only the answering person link and resolve an approval", async () => {
	const f = await makeFixture();
	const { approval, request } = await raiseApproval(f, "Approve?");
	assert.equal(approval.raisedRequest, request);
	await refused(resolveApproval(f, f.worker, approval.id, request, "approved"), "invalid");
	await refused(linkApproval(f, f.worker, approval.id, request), "invalid");
	await refused(resolveApproval(f, f.ann, approval.id, undefined, "approved"), "invalid");
	await refused(resolveApproval(f, f.ann, approval.id, request, "approved"), "invalid");
	await answerRequest(request, f.ann, approval.id, "approved");
	const resolved = await resolveApproval(f, f.ann, approval.id, request, "approved");
	assert.equal(resolved?.status, "approved");
	assert.equal(resolved?.request, request);
	assert.equal(resolved?.decidedBy?.kind, "person");
	assert.equal(resolved?.decidedBy?.person, f.ann.person);
});

it("rejects mismatched people, decisions, reasons, request ids and graph bindings", async () => {
	const f = await makeFixture();
	const first = await raiseApproval(f, "First");
	const otherGraph = await raiseApproval(f, "Other graph", [{ id: "b", kind: "custom", title: "B", dependsOn: [] }]);
	await refused(resolveApproval(f, f.ann, first.approval.id, otherGraph.request, "approved"), "invalid");
	await answerRequest(first.request, f.ann, first.approval.id, "approved", "yes");
	await refused(resolveApproval(f, f.bob, first.approval.id, first.request, "approved", "yes"), "invalid");
	await refused(resolveApproval(f, f.ann, first.approval.id, first.request, "rejected", "yes"), "invalid");
	await refused(resolveApproval(f, f.ann, first.approval.id, first.request, "approved", "no"), "invalid");
	await linkApproval(f, f.ann, first.approval.id, first.request);
	await refused(linkApproval(f, f.ann, first.approval.id, first.request), "invalid");
	const resolved = await resolveApproval(f, f.ann, first.approval.id, first.request, "approved", "yes");
	assert.equal(resolved?.status, "approved");

	const graph = await raiseApproval(f, "Graph A", [{ id: "a", kind: "custom", title: "A", dependsOn: [] }]);
	await answerRequest(graph.request, f.ann, graph.approval.id, "approved");
	await refused(resolveApproval(f, f.ann, graph.approval.id, otherGraph.request, "approved"), "invalid");
	const graphResolved = await resolveApproval(f, f.ann, graph.approval.id, graph.request, "approved");
	assert.equal(graphResolved?.status, "approved");
	assert.equal(graphResolved?.request, graph.request);
});
