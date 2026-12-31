import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, refused } from "@earendil-works/pi-roam/v1/testing";
import { RunKind } from "../contract.ts";
import { issueSdlcPlugin } from "../plugin.ts";
import runServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const S1 = ids.session("s1");

let k: KindServer<typeof RunKind>;
beforeEach(async () => {
	k = await kindServer({ name: issueSdlcPlugin.name, root: ROOT, server: runServer }, RunKind, context);
});
afterEach(() => k.close());

const input = {
	name: "integration",
	nodes: [{ id: "a", kind: "custom", title: "A", dependsOn: [] }],
};

it("maps a worker to an agent and refuses whole-run cancellation but allows node cancellation", async () => {
	const workspace = await k.workspace(S1);
	const run = await k.thingIn(workspace, "run", input);
	const worker = { kind: "worker", session: S1 } as const;
	await k.holding(worker as never, workspace, run, async (ref, ctx) => {
		await ref.claim!({ nodeId: "a", now: 1 }, ctx);
		assert.equal(ref.run!.value.attempts[0]?.status, "running");
		assert.equal(ref.run!.value.events.at(-1)?.actor.kind, "agent");
		await refused(ref.cancel!({}, ctx), "invalid");
		await ref.cancel!({ nodeId: "a", now: 2 }, ctx);
		assert.equal(ref.run!.value.states[0]?.status, "cancelled");
	});
});

it("requires a person for whole-run cancellation even for the server principal", async () => {
	const workspace = await k.workspace(S1);
	const run = await k.thingIn(workspace, "run", input);
	await k.holding({ kind: "server" } as never, workspace, run, async (ref, ctx) => {
		await refused(ref.cancel!({}, ctx), "invalid");
		assert.equal(ref.run!.value.status, "active");
	});
});

it("requires a person to resolve an approval and records that person", async () => {
	const workspace = await k.workspace(S1);
	const run = await k.thingIn(workspace, "run", input);
	const worker = { kind: "worker", session: S1 } as const;
	const ann = await k.person("Ann", workspace);
	await k.holding(worker as never, workspace, run, async (ref, ctx) => {
		const { approval } = await ref.request_approval!(
			{ kind: "execute", nodeId: "a", question: "Approve?", now: 1 },
			ctx,
		);
		await refused(ref.resolve_approval!({ approval: approval.id, decision: "approved", now: 2 }, ctx), "invalid");
	});
	await k.holding(ann, workspace, run, async (ref, ctx) => {
		await ref.resolve_approval!({ approval: 1, decision: "approved", now: 3 }, ctx);
		assert.equal(ref.run!.value.approvals[0]?.decidedBy?.kind, "person");
		assert.equal(ref.run!.value.approvals[0]?.status, "approved");
	});
});

it("keeps durable attempts and events across a server reload", async () => {
	const workspace = await k.workspace(S1);
	const run = await k.thingIn(workspace, "run", input);
	const worker = { kind: "worker", session: S1 } as const;
	await k.holding(worker as never, workspace, run, async (ref, ctx) => {
		await ref.claim!({ nodeId: "a", now: 1 }, ctx);
	});
	await k.reload();
	await k.holding(worker as never, workspace, run, async (ref) => {
		assert.equal(ref.run!.value.attempts.length, 1);
		assert.equal(ref.run!.value.attempts[0]?.status, "running");
		assert.ok(ref.run!.value.events.length >= 2);
	});
});

it("offers no write method to a Viewer", async () => {
	const workspace = await k.workspace(S1);
	const run = await k.thingIn(workspace, "run", input);
	const ann = await k.person("Ann", workspace);
	await k.role(workspace, run, { kind: "person", person: ann.person }, "viewer");
	await k.holding(ann, workspace, run, async (ref) => {
		assert.equal(ref.claim, undefined);
		assert.equal(ref.cancel, undefined);
		assert.equal(ref.run!.value.name, "integration");
	});
});
