// The tracker kind's harness part, as the session's worker gives it: direct tools while a tracker is held (none
// otherwise), the nearest tracker by default, the rules and the digest as prompt sections, and a refusal that reaches
// the agent as text. The tools run by an agent on a model: `harness.test.ts`.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids, type KindServer, kindServer, toolNames } from "@earendil-works/pi-roam/v1/testing";
import { TrackerKind } from "../contract.ts";
import { RULES } from "../digest.ts";
import { todosPlugin } from "../plugin.ts";
import trackerServer from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const S1 = ids.session("s1");

let k: KindServer<typeof TrackerKind>;
let s1: WorkspaceId;
beforeEach(async () => {
	k = await kindServer({ name: todosPlugin.name, root: ROOT, server: trackerServer }, TrackerKind, context);
	s1 = await k.workspace(S1);
});
afterEach(() => k.close());

const VERBS = [
	"add",
	"check",
	"decide_ask",
	"decide_resolve",
	"decide_supersede",
	"decide_withdraw",
	"drop",
	"list",
	"note",
	"reopen",
	"split",
];

describe("the harness part", () => {
	it("gives no tool and no prompt while no tracker is held", async () => {
		await k.giving({ session: S1, workspace: s1 }, [], async (part) => {
			assert.deepEqual(toolNames(part), []);
			assert.deepEqual(part.prompt ?? [], []);
		});
	});

	it("gives a direct tool per verb, the rules and a digest while a tracker is held", async () => {
		const tracker = await k.thingIn(s1, "release");
		await k.giving({ session: S1, workspace: s1 }, [tracker], async (part, ctx) => {
			assert.deepEqual(toolNames(part), VERBS.map((verb) => `walterra__todos__tracker__${verb}`).sort());
			const sections = part.prompt ?? [];
			assert.deepEqual(
				sections.map(({ key }) => key),
				["todo-rules", "todos"],
			);
			const [rules, digest] = await Promise.all(sections.map(({ render }) => render({} as never, ctx)));
			assert.equal(rules, RULES);
			assert.match(String(digest), /^tracker release: 0\/0 done\nthis tracker is empty/);
		});
	});

	it("names each tracker by id in the digest when several are held, and says which one the tools act on", async () => {
		const far = await k.thingIn(s1, "far");
		const near = await k.thingIn(s1, "near");
		await k.giving({ session: S1, workspace: s1 }, [far, near], async (part, ctx) => {
			const digest = String(await (part.prompt ?? [])[1]?.render({} as never, ctx));
			assert.match(digest, new RegExp(`tracker far \\(id ${far}\\): 0/0 done`));
			assert.match(digest, new RegExp(`tracker near \\(id ${near}\\): 0/0 done`));
			assert.match(digest, /last tracker listed/);
		});
	});
});
