import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, kindServer } from "@earendil-works/pi-roam/v1/testing";
import { type RunId, RunKind } from "../contract.ts";
import { createRun, emptyRun } from "../engine.ts";
import { RunKind as RunKindV1, RunValue as RunValueV1 } from "../model-v1.ts";
import { issueSdlcPlugin } from "../plugin.ts";
import runServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const S1 = ids.session("s1");
const input = {
	name: "legacy",
	nodes: [{ id: "a", kind: "custom", title: "A", dependsOn: [] }],
};

// The old facet is only a fixture: it writes a real version-1 value, then the test reloads the current facet over
// the same store. Keeping this declaration here also keeps the production plugin on its single current kind.
const LegacyValue = issueSdlcPlugin.thingValue(RunKindV1, "state", {
	version: 1,
	schema: RunValueV1,
	empty: emptyRun(),
});
const legacyServer = defineFacet((host) => {
	thingServer(host, RunKindV1, {
		values: [LegacyValue],
		// The fixture only makes and stores a run; it never opens an old object reference.
		implement: () => ({}) as never,
		making: async ({ thing, input }, ctx) => {
			await LegacyValue.start(thing, createRun(input, Date.now()), ctx);
		},
	});
});

it("migrates a version-1 run value when the version-2 facet reloads", async () => {
	const k = await kindServer({ name: issueSdlcPlugin.name, root: ROOT, server: legacyServer }, RunKindV1, context);
	try {
		const workspace = await k.workspace(S1);
		const run = await k.thingIn(workspace, "legacy", input);
		await k.world.reload(issueSdlcPlugin.name, context, runServer);
		const current = await k.host.root(
			async (ctx) => {
				const ref = await ctx.get(RunKind.contract, { workspace, thing: run as unknown as RunId });
				return ref.run?.value;
			},
			context,
			{ principal: { kind: "worker", session: S1 } },
		);
		assert.equal(current?.name, "legacy");
		assert.equal(current?.versions.length, 1);
		assert.equal(RunKind.info.versions.length, 2);
	} finally {
		await k.close();
	}
});
