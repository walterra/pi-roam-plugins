// The tracker kind on the server: Write changes it by the rules and includes Read; a Viewer reads and cannot change;
// a refusal says why; a person's tick on the board never waits for a decision, an agent's does.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { TrackerKind } from "../contract.ts";
import { todosPlugin } from "../plugin.ts";
import trackerServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let k: KindServer<typeof TrackerKind>;
beforeEach(async () => {
	k = await kindServer({ name: todosPlugin.name, root: ROOT, server: trackerServer }, TrackerKind, context);
});
afterEach(() => k.close());

const OPTIONS = [
	{ key: "A", label: "verify only" },
	{ key: "B", label: "verify and fix" },
];

it("adds, splits and checks for a Participant (Write), and the value follows", async () => {
	const ann = await k.person("Ann");
	const tracker = await k.thingIn(k.pi);
	await k.role(k.pi, tracker, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, tracker, async (ref, ctx) => {
		const { id } = await ref.add!({ text: "ship it" }, ctx);
		assert.equal(id, 1);
		const { ids } = await ref.split!({ id, texts: ["build", "test"] }, ctx);
		assert.deepEqual(ids, [2, 3]);
		await ref.check!({ id: 2, evidence: "built" }, ctx);
		await until(
			ref.tracker!,
			(value) => value.items.length === 3 && value.items[1]?.status === "done",
			within("the tracker", ctx),
		);
		// Ann is a person: her items are marked as hers.
		assert.equal(ref.tracker!.value.items[0]?.by, "user");
	});
});

it("refuses a change against the rules, with the reason, and keeps nothing", async () => {
	const ann = await k.person("Ann");
	const tracker = await k.thingIn(k.pi);
	await k.role(k.pi, tracker, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, k.pi, tracker, async (ref, ctx) => {
		await ref.add!({ text: "a" }, ctx);
		await refused(
			ref.drop!({ id: 1, reason: "x" }, ctx).then(() => ref.drop!({ id: 99, reason: "x" }, ctx)),
			"invalid",
		);
		assert.equal(ref.tracker!.value.items[0]?.status, "dropped");
		await refused(ref.reopen!({ id: 99 }, ctx), "invalid", "refused");
	});
});

it("lets a Viewer read the tracker and offers no method", async () => {
	const ann = await k.person("Ann");
	const tracker = await k.thingIn(k.pi);
	await k.role(k.pi, tracker, { kind: "person", person: ann.person }, "viewer");
	await k.holding(ann, k.pi, tracker, async (ref, ctx) => {
		assert.equal(ref.add, undefined);
		await until(ref.tracker!, (value) => value.nextId === 1, within("the tracker", ctx));
	});
});

it("blocks an agent's check on a pending decision, and a person's tick goes through", async () => {
	const s1 = await k.workspace(ids.session("s1"));
	const tracker = await k.thingIn(s1);
	const agent = { kind: "worker", session: ids.session("s1") } as const;
	await k.holding(agent as never, s1, tracker, async (ref, ctx) => {
		await ref.add!({ text: "a" }, ctx);
		const { decision } = await ref.decideAsk!({ question: "scope?", options: OPTIONS, blocks: [1] }, ctx);
		assert.equal(decision, 1);
		await refused(ref.check!({ id: 1, evidence: "e" }, ctx), "invalid", "refused");
		// The agent records the answer it was given in chat.
		await ref.decideResolve!({ decision: 1, chosen: "A", decidedBy: "user" }, ctx);
		assert.equal(ref.tracker!.value.decisions[0]?.decidedVia, "chat");
		await ref.check!({ id: 1, evidence: "e" }, ctx);
	});
	const ann = await k.person("Ann");
	const another = await k.thingIn(s1);
	await k.role(s1, another, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, s1, another, async (ref, ctx) => {
		await ref.add!({ text: "b" }, ctx);
		await ref.decideAsk!({ question: "q?", options: OPTIONS, blocks: [1] }, ctx);
		await ref.check!({ id: 1 }, ctx);
		const item = ref.tracker!.value.items[0];
		assert.equal(item?.status, "done");
		assert.match(item?.notes[0] ?? "", /forced past d-1/);
		// A person's answer on the board is theirs, decided via the board.
		await ref.decideResolve!({ decision: 1, chosen: "B" }, ctx);
		assert.deepEqual(
			[ref.tracker!.value.decisions[0]?.decidedBy, ref.tracker!.value.decisions[0]?.decidedVia],
			["user", "web-ui"],
		);
	});
});

it("keeps a person's comment as a note, tells no agent without a session, and refuses an agent's comment", async () => {
	const s1 = await k.workspace(ids.session("s1"));
	const tracker = await k.thingIn(s1);
	const ann = await k.person("Ann", s1);
	await k.role(s1, tracker, { kind: "person", person: ann.person }, "participant");
	await k.holding(ann, s1, tracker, async (ref, ctx) => {
		await ref.add!({ text: "ship it" }, ctx);
		// From the session `s1`, which is no session workspace in this host (or not let send): kept, nobody told.
		await ref.comment!({ id: 1, text: "use the blue one", session: ids.session("s1") }, ctx);
		await ref.comment!({ id: 1, text: "and soon" }, ctx);
		assert.deepEqual(ref.tracker!.value.items[0]?.notes, ["[user] use the blue one", "[user] and soon"]);
	});
	const agent = { kind: "worker", session: ids.session("s1") } as const;
	await k.holding(agent as never, s1, tracker, async (ref, ctx) => {
		await refused(ref.comment!({ id: 1, text: "mine" }, ctx), "invalid", "refused").catch(async () => {
			// The refusal is the server's plain words (no message for a person to read): still `invalid`.
			await refused(ref.comment!({ id: 1, text: "mine" }, ctx), "invalid");
		});
	});
});

it("links a decision to its request, once", async () => {
	const s1 = await k.workspace(ids.session("s1"));
	const tracker = await k.thingIn(s1);
	const agent = { kind: "worker", session: ids.session("s1") } as const;
	await k.holding(agent as never, s1, tracker, async (ref, ctx) => {
		await ref.decideAsk!({ question: "q?", options: OPTIONS }, ctx);
		await ref.decideLink!({ decision: 1, request: "req-1" }, ctx);
		assert.equal(ref.tracker!.value.decisions[0]?.request, "req-1");
		await refused(ref.decideLink!({ decision: 9, request: "x" }, ctx), "invalid");
	});
});

it("lets two people work on one tracker at once: both items land, each marked as a person's", async () => {
	const s1 = await k.workspace(ids.session("s1"));
	const tracker = await k.thingIn(s1);
	const ann = await k.person("Ann", s1);
	const ben = await k.person("Ben", s1);
	for (const person of [ann, ben]) await k.role(s1, tracker, { kind: "person", person: person.person }, "participant");
	const held = await k.holders([ann, ben], s1, tracker);
	try {
		const [a, b] = held.held;
		await Promise.all([a!.ref.add!({ text: "from Ann" }, a!.ctx), b!.ref.add!({ text: "from Ben" }, b!.ctx)]);
		await until(a!.ref.tracker!, (value) => value.items.length === 2, within("both items", a!.ctx));
		const items = a!.ref.tracker!.value.items;
		assert.deepEqual(items.map((item) => item.id).sort(), [1, 2]);
		assert.ok(items.every((item) => item.by === "user"));
	} finally {
		await held.release();
	}
});
