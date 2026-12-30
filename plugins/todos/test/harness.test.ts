// The tracker's tools with an agent on a faux model (`testHarness`): a script makes a tracker, the direct tools then
// plan, check and refuse by the rules, and the digest is in the prompt the next request carries.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	SessionRequests,
	sessionOf,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { TrackerKind } from "../contract.ts";
import type { Tracker } from "../model.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const TOOL = (verb: string) => `walterra__todos__tracker__${verb}`;

let t: TestServer;
let h: TestHarness;
beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT], settings: "agent thing" }, context);
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

const turn = (...calls: ReturnType<typeof fauxToolCall>[]) => fauxAssistantMessage(calls, { stopReason: "toolUse" });

it("makes a tracker from a script, then plans, checks and is refused by the rules with direct tools", async () => {
	h.respond([
		turn(
			fauxToolCall("codemode", { code: 'return await tools.walterra__todos__tracker__make({ name: "release" });' }),
		),
		fauxAssistantMessage([fauxText("Made.")]),
	]);
	assert.equal((await h.ask("Track the release.", context)).status, "done");

	h.respond([
		turn(fauxToolCall(TOOL("add"), { text: "ship it" })),
		turn(fauxToolCall(TOOL("split"), { id: 1, texts: ["build", "test"] })),
		turn(fauxToolCall(TOOL("check"), { id: 1, evidence: "all done" })),
		turn(fauxToolCall(TOOL("check"), { id: 2, evidence: "built" })),
		fauxAssistantMessage([fauxText("Planned.")]),
	]);
	assert.equal((await h.ask("Plan it.", context)).status, "done");
	const texts = h.results().map(({ text }) => text);
	assert.deepEqual(texts.slice(-4), [
		"added #1",
		"added #2, #3 under #1",
		"todos: open children: #2, #3",
		"checked #2",
	]);
	assert.equal(h.results().at(-2)?.isError, true);

	// The digest the next request carries: the rules (constant) and the open work.
	h.respond([fauxAssistantMessage([fauxText("Ok.")])]);
	await h.ask("Where are we?", context);
	assert.match(h.sections().get("todo-rules") ?? "", /Todo tracker rules/);
	assert.match(h.sections().get("todos") ?? "", /tracker release: 1\/3 done\n\[ \] #1 ship it\n {2}\[ \] #3 test/);
});

it("asks a decision with a request that shows as a card, links it, and closes it when the agent records the answer", async () => {
	h.respond([
		turn(
			fauxToolCall("codemode", { code: 'return await tools.walterra__todos__tracker__make({ name: "release" });' }),
		),
		fauxAssistantMessage([fauxText("Made.")]),
	]);
	await h.ask("Track the release.", context);
	const made = h.results()[0]!.text;
	const tracker = JSON.parse(made.slice(made.indexOf("{"))).tracker as string;

	h.respond([
		turn(fauxToolCall(TOOL("add"), { text: "deploy" })),
		turn(
			fauxToolCall(TOOL("decide_ask"), {
				question: "Where to?",
				options: [
					{ key: "A", label: "staging" },
					{ key: "B", label: "prod" },
				],
				recommendation: "A",
				blocks: [1],
			}),
		),
		fauxAssistantMessage([fauxText("Waiting.")]),
	]);
	await h.ask("Deploy it.", context);
	assert.match(h.results().at(-1)?.text ?? "", /^asked d-1;/);
	const held = await h.held(tracker as never, () => true, context);
	const read = () => withTicks(held.ref as never, "read") as { tracker: { value: Tracker } } | undefined;
	const request = read()?.tracker.value.decisions[0]?.request;
	assert.ok(request, "the decision is linked to the request the agent raised");

	// The digest shows it pending, with its options.
	h.respond([
		turn(fauxToolCall(TOOL("decide_resolve"), { decision: 1, chosen: "A", decidedBy: "user" })),
		fauxAssistantMessage([fauxText("Recorded.")]),
	]);
	await h.ask("Staging.", context);
	assert.equal(h.results().at(-1)?.text, "recorded d-1: A");
	assert.equal(read()?.tracker.value.decisions[0]?.status, "decided");
});

/** The tracker `name` the agent makes in the session, with an item and a decision it asked (a request linked to it). */
async function planned(): Promise<string> {
	h.respond([
		turn(
			fauxToolCall("codemode", { code: 'return await tools.walterra__todos__tracker__make({ name: "release" });' }),
		),
		fauxAssistantMessage([fauxText("Made.")]),
	]);
	await h.ask("Track the release.", context);
	const made = h.results()[0]!.text;
	const tracker = JSON.parse(made.slice(made.indexOf("{"))).tracker as string;
	h.respond([
		turn(fauxToolCall(TOOL("add"), { text: "deploy" })),
		turn(
			fauxToolCall(TOOL("decide_ask"), {
				question: "Where to?",
				options: [
					{ key: "A", label: "staging" },
					{ key: "B", label: "prod" },
				],
			}),
		),
		fauxAssistantMessage([fauxText("Waiting.")]),
	]);
	await h.ask("Deploy it.", context);
	return tracker;
}

/** The tracker as someone with Write holds it. */
type Writer = NonNullable<ReturnType<typeof writerOf>>;
const writerOf = (ref: Reference<typeof TrackerKind.contract>) => withTicks(ref, "write");

/** Runs `fn` on the tracker as the machine's owner: a person with Send on the session. */
async function asPerson<T>(tracker: string, fn: (ref: Writer, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	const principal = await owner(t, context);
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(TrackerKind.contract, { workspace: h.workspace, thing: tracker as never });
			const write = writerOf(ref);
			assert.ok(write !== undefined);
			return fn(write, ctx);
		},
		context,
		{ principal },
	);
}

/** Waits until the agent has answered something new since `since` and is idle again: it ran on what it was told. */
async function answeredSince(since: number): Promise<void> {
	await waitUntil(async () => {
		const answer = await t.host.root(
			async (ctx) =>
				(await ctx.get(SessionControl, { session: sessionOf(h.workspace) })).answer({ entries: 4 }, ctx),
			context,
		);
		return answer.state === "idle" && (answer.answers.at(-1)?.at ?? 0) >= since;
	}, 10_000);
}

it("wakes the session's agent on a person's comment from the board", async () => {
	const tracker = await planned();
	const since = Date.now();
	h.respond([fauxAssistantMessage([fauxText("Saw the comment.")])]);
	await asPerson(tracker, (ref, ctx) =>
		ref.comment({ id: 1, text: "use the blue one", session: sessionOf(h.workspace) }, ctx),
	);
	await answeredSince(since);
});

it("settles the decision's request and wakes the agent when a person answers on the board", async () => {
	const tracker = await planned();
	const since = Date.now();
	h.respond([fauxAssistantMessage([fauxText("Heard the answer.")])]);
	// No session given: the wake comes from the request's settlement, wherever the board is shown.
	await asPerson(tracker, (ref, ctx) => ref.decideResolve({ decision: 1, chosen: "B" }, ctx));
	await answeredSince(since);
	const requests = await t.host.root(
		async (ctx) =>
			(await ctx.get(SessionRequests, { session: sessionOf(h.workspace) })).page({ closed: true, limit: 10 }, ctx),
		context,
		{ principal: { kind: "worker", session: sessionOf(h.workspace) } },
	);
	assert.equal(requests.rows.length, 1, "the request is closed: it left the open ones");
});

/** Polls `check` until it holds or `ms` pass. */
async function waitUntil(check: () => boolean | Promise<boolean>, ms: number): Promise<void> {
	const end = Date.now() + ms;
	while (!(await check())) {
		if (Date.now() > end) throw new Error("waitUntil: timed out");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
}
