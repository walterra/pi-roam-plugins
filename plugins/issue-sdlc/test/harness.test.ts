import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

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

it("registers the worker tools, including request-approval", async () => {
	const code = `
		const { run } = await tools.walterra__sdlc__run__make({
			name: "issue",
			nodes: [{ id: "a", kind: "custom", title: "A", dependsOn: [] }],
		});
		const { approval } = await tools.walterra__sdlc__run__request_approval({
			run,
			kind: "execute",
			nodeId: "a",
			question: "Approve this attempt?",
		});
		const { run: snapshot } = await tools.walterra__sdlc__run__read({ run });
		return { run, approval, snapshot };
	`;
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Requested.")]),
	]);
	assert.equal((await h.ask("Request an approval.", context)).status, "done");
	const result = h.results().at(-1);
	assert.equal(result?.isError, false, result?.text);
	const { approval, snapshot } = JSON.parse(result!.text.slice(result!.text.indexOf("{"))) as {
		approval: { id: number; kind: string; status: string; raisedRequest?: string };
		snapshot: { approvals: { id: number; raisedRequest?: string }[] };
	};
	assert.equal(approval.kind, "execute");
	assert.equal(approval.status, "pending");
	assert.ok(approval.id >= 1);
	assert.ok(approval.raisedRequest);
	assert.equal(snapshot.approvals[0]?.raisedRequest, approval.raisedRequest);
});
