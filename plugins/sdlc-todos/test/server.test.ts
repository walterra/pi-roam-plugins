import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { RunKind } from "@walterra/pi-roam-plugin-sdlc/contract";
import { TrackerKind } from "@walterra/pi-roam-plugin-todos/contract";
import runServer from "../../issue-sdlc/server.ts";
import trackerServer from "../../todos/server.ts";
import { AdapterKind } from "../model.ts";
import { sdlcTodosPlugin } from "../plugin.ts";
import adapterServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const S1 = ids.session("s1");
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

let k: KindServer<typeof AdapterKind>;
beforeEach(async () => {
	k = await kindServer({ name: sdlcTodosPlugin.name, root: ROOT, server: adapterServer }, AdapterKind, context, [
		{ name: "walterra.sdlc", facet: runServer },
		{ name: "walterra.todos", facet: trackerServer },
	]);
});
afterEach(() => k.close());

it("persists only projection links and the sync cursor across reload", async () => {
	const workspace = await k.workspace(S1);
	const run = await k.things.make(
		{
			kind: RunKind.name,
			name: "run",
			workspace,
			input: { name: "run", nodes: [{ id: "a", kind: "custom", title: "A", dependsOn: [] }] },
			by: BY,
		},
		context,
	);
	const tracker = await k.things.make(
		{ kind: TrackerKind.name, name: "tracker", workspace, input: {}, by: BY },
		context,
	);
	const adapter = await k.thingIn(workspace, "adapter", { run, tracker });
	const worker = { kind: "worker", session: S1 } as const;
	await k.holding(worker as never, workspace, adapter, async (ref, ctx) => {
		assert.equal(ref.adapter!.value.run, run);
		assert.equal(ref.adapter!.value.tracker, tracker);
		await ref.record!(
			{
				nodes: [{ nodeId: "a", item: 1, status: "ready" }],
				attempts: [],
				decisions: [],
				lastEvent: 4,
			},
			ctx,
		);
		assert.equal(ref.adapter!.value.nodes[0]?.item, 1);
	});
	await k.reload();
	await k.holding(worker as never, workspace, adapter, async (ref) => {
		assert.equal(ref.adapter!.value.lastEvent, 4);
		assert.deepEqual(ref.adapter!.value.nodes, [{ nodeId: "a", item: 1, status: "ready" }]);
		assert.equal(ref.adapter!.value.attempts.length, 0);
	});
});
