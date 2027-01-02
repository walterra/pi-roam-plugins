import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { agentTool, BACKGROUND_CONTEXT as context, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import {
	owner,
	person,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type Approval, type RunId, RunKind } from "@walterra/pi-roam-plugin-sdlc/contract";
import { type TrackerId, TrackerKind } from "@walterra/pi-roam-plugin-todos/contract";
import type { Tracker } from "../../todos/model.ts";
import { type AdapterId, AdapterKind } from "../model.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SDLC_ROOT = fileURLToPath(new URL("../../issue-sdlc/", import.meta.url));
const TODOS_ROOT = fileURLToPath(new URL("../../todos/", import.meta.url));
const RUN_MAKE = agentTool(RunKind.name, "make");
const RUN_CLAIM = agentTool(RunKind.name, "claim");
const RUN_FINISH = agentTool(RunKind.name, "finish");
const RUN_CANCEL = agentTool(RunKind.name, "cancel");
const TRACKER_ADD = agentTool(TrackerKind.name, "add");
const ADAPTER_MAKE = agentTool(AdapterKind.name, "make");
const ADAPTER_SYNC = agentTool(AdapterKind.name, "sync");

let t: TestServer;
let h: TestHarness;
let askSequence = 0;
beforeEach(async () => {
	askSequence = 0;
	t = await testServer({ plugins: [ROOT, SDLC_ROOT, TODOS_ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT, SDLC_ROOT, TODOS_ROOT], settings: "agent thing" }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const turn = (...calls: ReturnType<typeof fauxToolCall>[]) => fauxAssistantMessage(calls, { stopReason: "toolUse" });

type Ids = { run: string; adapter: string; tracker: string };

function resultJson<T>(text: string): T {
	return JSON.parse(text.slice(text.indexOf("{"))) as T;
}

async function runCode<T>(code: string): Promise<T> {
	h.respond([turn(fauxToolCall("codemode", { code })), fauxAssistantMessage([fauxText("Done.")])]);
	const prompt = `Run workflow ${++askSequence}.`;
	assert.equal((await h.ask(prompt, context)).status, "done");
	const tool = h.results().at(-1);
	assert.equal(tool?.isError, false, tool?.text);
	return resultJson<T>(tool!.text);
}

async function makeIds(nodes = '[{"id":"a","kind":"custom","title":"A","dependsOn":[]}]'): Promise<Ids> {
	return runCode<Ids>(`
		const { run } = await tools.${RUN_MAKE}({ name: "issue", nodes: ${nodes} });
		const { adapter, tracker } = await tools.${ADAPTER_MAKE}({ run });
		return { run, adapter, tracker };
	`);
}

async function readTracker(id: string): Promise<Tracker | undefined> {
	const principal = await owner(t, context);
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(TrackerKind.contract, { workspace: h.workspace, thing: id as TrackerId });
			const watching = await ref.tracker?.watch(ctx);
			watching?.start(async () => {});
			return ref.tracker?.value;
		},
		context,
		{ principal },
	);
}

async function readAdapter(id: string) {
	const principal = await owner(t, context);
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(AdapterKind.contract, { workspace: h.workspace, thing: id as AdapterId });
			const watching = await ref.adapter?.watch(ctx);
			watching?.start(async () => {});
			return ref.adapter?.value;
		},
		context,
		{ principal },
	);
}

async function requestApproval(run: string, question: string): Promise<Approval> {
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(RunKind.contract, { workspace: h.workspace, thing: run as RunId });
			const { approval } = await ref.request_approval!({ kind: "execute", nodeId: "a", question, now: 1 }, ctx);
			return approval;
		},
		context,
		{ principal: { kind: "worker", session: h.session } },
	);
}

async function resolveRunAs(
	run: string,
	approval: number,
	who: PiRoamPrincipal,
	decision: "approved" | "rejected" | "withdrawn",
): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(RunKind.contract, { workspace: h.workspace, thing: run as RunId });
			await ref.resolve_approval!({ approval, decision, now: 2 }, ctx);
		},
		context,
		{ principal: who },
	);
}

async function answerTrackerAs(tracker: string, decision: number, chosen: string, who: PiRoamPrincipal): Promise<void> {
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(TrackerKind.contract, { workspace: h.workspace, thing: tracker as TrackerId });
			await ref.decideResolve!({ decision, chosen }, ctx);
		},
		context,
		{ principal: who },
	);
}

it("runs make and sync through worker tools and retries without duplicate tracker items", async () => {
	const ids = await makeIds();
	const synced = await runCode<{ first: { nodes: number }; second: { nodes: number } }>(`
		const first = await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });
		const second = await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });
		return { first, second };
	`);
	assert.equal(synced.first.nodes, 1);
	assert.equal(synced.second.nodes, 1);

	await runCode<unknown>(`
		const { attempt } = await tools.${RUN_CLAIM}({ run: ${JSON.stringify(ids.run)}, nodeId: "a" });
		await tools.${RUN_FINISH}({ run: ${JSON.stringify(ids.run)}, attempt: attempt.id, outcome: "succeeded", artifact: { kind: "text", uri: "artifact://evidence" } });
		await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });
		return await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });
	`);

	const tracker = await readTracker(ids.tracker);
	assert.equal(tracker?.items.length, 2);
	assert.ok(tracker?.items.every((item) => item.status === "done"));
	assert.ok(tracker?.items.some((item) => item.evidence?.includes("artifact://evidence")));
});

it("recovers an interrupted projection and preserves retry and cancellation history", async () => {
	const ids = await makeIds('[{"id":"a","kind":"custom","title":"A","dependsOn":[],"maxAttempts":2}]');
	const partial = await runCode<{ synced: { nodes: number } }>(`
		await tools.${TRACKER_ADD}({ tracker: ${JSON.stringify(ids.tracker)}, text: "[sdlc:issue] a: A" });
		const synced = await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });
		return { synced };
	`);
	assert.equal(partial.synced.nodes, 1);
	assert.equal((await readTracker(ids.tracker))?.items.length, 1);
	assert.equal((await readAdapter(ids.adapter))?.nodes.length, 1);

	await runCode<unknown>(`
		const { attempt } = await tools.${RUN_CLAIM}({ run: ${JSON.stringify(ids.run)}, nodeId: "a", now: 1 });
		await tools.${RUN_FINISH}({ run: ${JSON.stringify(ids.run)}, attempt: attempt.id, outcome: "failed", error: "no", now: 2 });
		await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });
		return {};
	`);
	let tracker = await readTracker(ids.tracker);
	assert.equal(tracker?.items.length, 2);
	assert.equal(tracker?.items.find((item) => item.parent === undefined)?.status, "open");
	assert.equal(tracker?.items.find((item) => item.parent !== undefined)?.status, "dropped");

	await runCode<unknown>(`
		const { attempt } = await tools.${RUN_CLAIM}({ run: ${JSON.stringify(ids.run)}, nodeId: "a", now: 3 });
		await tools.${RUN_FINISH}({ run: ${JSON.stringify(ids.run)}, attempt: attempt.id, outcome: "succeeded", artifact: { kind: "patch", uri: "artifact://retry" }, now: 4 });
		await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });
		return {};
	`);
	tracker = await readTracker(ids.tracker);
	assert.equal(tracker?.items.length, 3);
	assert.equal(tracker?.items.find((item) => item.parent === undefined)?.status, "done");
	assert.equal(tracker?.items.filter((item) => item.parent !== undefined).at(-1)?.status, "done");
	assert.ok(tracker?.items.some((item) => item.evidence?.includes("artifact://retry")));

	await runCode<unknown>(`
		await tools.${RUN_CANCEL}({ run: ${JSON.stringify(ids.run)}, nodeId: "a", now: 5 });
		await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });
		return {};
	`);
	tracker = await readTracker(ids.tracker);
	assert.equal(tracker?.items.find((item) => item.parent === undefined)?.status, "dropped");
	assert.equal(tracker?.items.filter((item) => item.parent !== undefined).length, 2);
});

it("does not overwrite a person's tracker decision when the run approval changes", async () => {
	const ids = await makeIds();
	const approval = await requestApproval(ids.run, "Continue?");
	await runCode<unknown>(`return await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });`);
	let tracker = await readTracker(ids.tracker);
	const decision = tracker?.decisions[0];
	assert.equal(decision?.status, "pending");
	assert.ok(decision !== undefined);

	const ann = await person(t, { name: "Ann", in: [h.workspace], role: "editor" }, context);
	await answerTrackerAs(ids.tracker, decision.id, "B", ann);
	await resolveRunAs(ids.run, approval.id, ann, "approved");
	await runCode<unknown>(`return await tools.${ADAPTER_SYNC}({ adapter: ${JSON.stringify(ids.adapter)} });`);

	tracker = await readTracker(ids.tracker);
	assert.equal(tracker?.decisions[0]?.status, "decided");
	assert.equal(tracker?.decisions[0]?.chosen, "B");
	assert.equal(tracker?.decisions[0]?.decidedBy, "user");
	assert.equal((await readAdapter(ids.adapter))?.decisions[0]?.status, "approved");
});
