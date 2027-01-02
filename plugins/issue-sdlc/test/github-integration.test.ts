import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentTool,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	Request,
	type RequestId,
} from "@earendil-works/pi-roam/v1";
import {
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type Approval, type RunId, RunKind, type RunValue } from "../contract.ts";
import { resetGitHubBackendForTests, safeGitHubError } from "../github-backend.ts";
import { assertGitHubRef } from "../github-shared.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const GITHUB_ISSUES = agentTool(RunKind.name, "github-issues");
const GITHUB_INTAKE = agentTool(RunKind.name, "github-intake");
const GITHUB_PR_REQUEST = agentTool(RunKind.name, "github-pr-request");
const GITHUB_PR = agentTool(RunKind.name, "github-pr");
const RUN_READY = agentTool(RunKind.name, "ready");
const RUN_CLAIM = agentTool(RunKind.name, "claim");
const RUN_FINISH = agentTool(RunKind.name, "finish");
const RUN_READ = agentTool(RunKind.name, "read");

const issue = {
	number: 183,
	title: "Fix chart labels",
	body: "Implement the chart label fix and tests.",
	url: "https://github.com/walterra/ordito/issues/183",
	author: "octocat",
	association: "MEMBER",
};

let t: TestServer;
let h: TestHarness;
let askSequence = 0;
let previousBackend: string | undefined;
let previousIssues: string | undefined;
let previousAllowReal: string | undefined;

beforeEach(async () => {
	askSequence = 0;
	previousBackend = process.env.SDLC_GITHUB_BACKEND;
	previousIssues = process.env.SDLC_GITHUB_MOCK_ISSUES;
	previousAllowReal = process.env.SDLC_GITHUB_ALLOW_REAL;
	process.env.SDLC_GITHUB_BACKEND = "mock";
	process.env.SDLC_GITHUB_MOCK_ISSUES = JSON.stringify([issue]);
	process.env.SDLC_GITHUB_ALLOW_REAL = "0";
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT], settings: "agent thing" }, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		resetGitHubBackendForTests();
		if (previousBackend === undefined) delete process.env.SDLC_GITHUB_BACKEND;
		else process.env.SDLC_GITHUB_BACKEND = previousBackend;
		if (previousIssues === undefined) delete process.env.SDLC_GITHUB_MOCK_ISSUES;
		else process.env.SDLC_GITHUB_MOCK_ISSUES = previousIssues;
		if (previousAllowReal === undefined) delete process.env.SDLC_GITHUB_ALLOW_REAL;
		else process.env.SDLC_GITHUB_ALLOW_REAL = previousAllowReal;
	}
});

function resultJson<T>(text: string): T {
	return JSON.parse(text.slice(text.indexOf("{"))) as T;
}

async function runCode<T>(code: string): Promise<T> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask(`GitHub integration ${++askSequence}.`, context)).status, "done");
	const result = h.results().at(-1);
	assert.equal(result?.isError, false, result?.text);
	return resultJson<T>(result!.text);
}

async function answerAndResolve(approval: Approval, run: RunId, who: PiRoamPrincipal) {
	assert.ok(approval.raisedRequest);
	const request = approval.raisedRequest as RequestId;
	await t.host.root(
		async (ctx) => {
			const held = await ctx.get(Request, { request });
			await held.answer!(
				{ answer: { approval: approval.id, decision: "approved", reason: "approved exact PR" } },
				ctx,
			);
		},
		context,
		{ principal: who },
	);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(RunKind.contract, { workspace: h.workspace, thing: run });
			await ref.link_approval_request!({ approval: approval.id, request }, ctx);
			await ref.resolve_approval!(
				{ approval: approval.id, decision: "approved", request, reason: "approved exact PR", now: 20 },
				ctx,
			);
		},
		context,
		{ principal: who },
	);
}

it("intakes a GitHub issue through the server adapter and completes an approved PR with a mock backend", async () => {
	const listed = await runCode<{ issues: (typeof issue)[] }>(`
		const result = await tools.${GITHUB_ISSUES}({ repository: "walterra/ordito" });
		return result;
	`);
	assert.deepEqual(listed.issues, [issue]);

	const { runs } = await runCode<{ runs: RunId[] }>(`
		return await tools.${GITHUB_INTAKE}({ repository: "walterra/ordito", issues: [183] });
	`);
	assert.equal(runs.length, 1);
	const run = runs[0]!;

	const prepared = await runCode<{ approval: Approval; operation: string }>(`
		const ready = await tools.${RUN_READY}({ run: ${JSON.stringify(run)} });
		const implement = ready.nodes.find((node) => node.id === "implement");
		const claimedImplement = await tools.${RUN_CLAIM}({ run: ${JSON.stringify(run)}, nodeId: implement.id });
		await tools.${RUN_FINISH}({
			run: ${JSON.stringify(run)},
			attempt: claimedImplement.attempt.id,
			outcome: "succeeded",
			artifact: {
				kind: "patch",
				uri: "local://patch/183",
				content: "diff --git a/README.md b/README.md\\n--- a/README.md\\n+++ b/README.md\\n@@ -1 +1 @@\\n-old\\n+new\\n",
			},
		});
		const testReady = await tools.${RUN_READY}({ run: ${JSON.stringify(run)} });
		const test = testReady.nodes.find((node) => node.id === "test");
		const claimedTest = await tools.${RUN_CLAIM}({ run: ${JSON.stringify(run)}, nodeId: test.id });
		await tools.${RUN_FINISH}({
			run: ${JSON.stringify(run)},
			attempt: claimedTest.attempt.id,
			outcome: "succeeded",
			artifact: { kind: "evidence", uri: "local://tests/183", content: "tests passed" },
		});
		return await tools.${GITHUB_PR_REQUEST}({
			run: ${JSON.stringify(run)},
			nodeId: "pr",
			base: "main",
			title: "Fix #183: chart labels",
			body: "Approved exact smoke PR",
		});
	`);
	assert.ok(prepared.approval.raisedRequest);
	assert.ok(prepared.operation);

	const early = await runCode<{ error: string }>(`
		try {
			await tools.${GITHUB_PR}({ run: ${JSON.stringify(run)}, operation: ${JSON.stringify(prepared.operation)} });
			return { error: "unexpected success" };
		} catch (error) {
			return { error: String(error) };
		}
	`);
	assert.match(early.error, /approval|ready|person/i);

	const ann = await owner(t, context);
	await answerAndResolve(prepared.approval, run, ann);

	const completed = await runCode<{ pr: { url: string; number: number }; attempt: number }>(`
		return await tools.${GITHUB_PR}({ run: ${JSON.stringify(run)}, operation: ${JSON.stringify(prepared.operation)} });
	`);
	assert.match(completed.pr.url, /^local:\/\/mock-pr\//);
	assert.equal(completed.attempt, 3);

	const repeated = await runCode<{ pr: { url: string }; attempt: number }>(`
		return await tools.${GITHUB_PR}({ run: ${JSON.stringify(run)}, operation: ${JSON.stringify(prepared.operation)} });
	`);
	assert.equal(repeated.pr.url, completed.pr.url);
	assert.equal(repeated.attempt, completed.attempt, "retry must reuse the same attempt and PR");

	const { run: snapshot } = await runCode<{ run: RunValue }>(`
		return await tools.${RUN_READ}({ run: ${JSON.stringify(run)} });
	`);
	assert.equal(snapshot.status, "completed");
	assert.equal(snapshot.attempts.length, 3);
	assert.equal(snapshot.artifacts.length, 3);
	assert.equal(snapshot.approvals[0]?.status, "approved");
	assert.equal(snapshot.approvals[0]?.decidedBy?.kind, "person");
	assert.ok(snapshot.artifacts.some((artifact) => artifact.kind === "url" && artifact.uri === completed.pr.url));
	assert.match(snapshot.approvals[0]?.question ?? "", /sdlc\/issue-183/);
	assert.match(snapshot.approvals[0]?.question ?? "", /Approved exact smoke PR/);
});

it("validates Git refs and redacts credentials from backend errors", () => {
	assert.doesNotThrow(() => assertGitHubRef("main", "base"));
	assert.doesNotThrow(() => assertGitHubRef("sdlc/issue-183", "head"));
	for (const ref of ["../main", "feature//main", "feature main", "feature\\main", "feature[main", "feature\u0000main"])
		assert.throws(() => assertGitHubRef(ref, "test"), /github: invalid/);
	const error = safeGitHubError(new Error("failed with ghp_example and github_pat_example"));
	assert.ok(!error.includes("ghp_example"));
	assert.ok(!error.includes("github_pat_example"));
});

it("rejects repositories outside the person-approved allowlist", async () => {
	const result = await runCode<{ error: string }>(`
		try {
			await tools.${GITHUB_ISSUES}({ repository: "walterra/not-allowed" });
			return { error: "unexpected success" };
		} catch (error) {
			return { error: String(error) };
		}
	`);
	assert.match(result.error, /allowlist/i);
});
