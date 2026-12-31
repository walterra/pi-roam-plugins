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

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const RUN_MAKE = agentTool(RunKind.name, "make");
const RUN_READ = agentTool(RunKind.name, "read");
const RUN_READY = agentTool(RunKind.name, "ready");
const RUN_CLAIM = agentTool(RunKind.name, "claim");
const RUN_FINISH = agentTool(RunKind.name, "finish");
const RUN_REQUEST_APPROVAL = agentTool(RunKind.name, "request-approval");

// This is deliberately a local, untrusted issue list. The simulation never calls GitHub or creates a real PR.
const issues = [
	{ number: 101, title: "Add retry handling", body: "Implement bounded retries and tests." },
	{ number: 102, title: "Update workflow documentation", body: "Document the local workflow." },
];

type Issue = (typeof issues)[number];
type RunRef = { run: string; issue: Issue };
type ApprovalRef = RunRef & { approval: Approval };
type SimulatedPR = {
	number: number;
	url: string;
	title: string;
	body: string;
	head: string;
	base: string;
	issue: number;
	simulated: boolean;
};
type SimulationResult = {
	prs: { run: string; issue: Issue; pr: SimulatedPR; snapshot: RunValue }[];
};

let t: TestServer;
let h: TestHarness;
let askSequence = 0;

beforeEach(async () => {
	askSequence = 0;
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

function resultJson<T>(text: string): T {
	return JSON.parse(text.slice(text.indexOf("{"))) as T;
}

async function runCode<T>(code: string): Promise<T> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await h.ask(`Local issue-to-PR simulation ${++askSequence}.`, context)).status, "done");
	const result = h.results().at(-1);
	assert.equal(result?.isError, false, result?.text);
	return resultJson<T>(result!.text);
}

async function answerAndResolve(item: ApprovalRef, who: PiRoamPrincipal) {
	assert.ok(item.approval.raisedRequest);
	const request = item.approval.raisedRequest as RequestId;
	await t.host.root(
		async (ctx) => {
			const held = await ctx.get(Request, { request });
			await held.answer!(
				{ answer: { approval: item.approval.id, decision: "approved", reason: "looks good" } },
				ctx,
			);
		},
		context,
		{ principal: who },
	);
	await t.host.root(
		async (ctx) => {
			const ref = await ctx.get(RunKind.contract, { workspace: h.workspace, thing: item.run as RunId });
			await ref.link_approval_request!({ approval: item.approval.id, request }, ctx);
			await ref.resolve_approval!(
				{ approval: item.approval.id, decision: "approved", request, reason: "looks good", now: 10 },
				ctx,
			);
		},
		context,
		{ principal: who },
	);
}

it("intakes a local issue list and simulates PRs through durable SDLC runs", async () => {
	const intake = await runCode<{ approvals: ApprovalRef[] }>(`
		const issues = ${JSON.stringify(issues)};
		const items = [];
		for (const issue of issues) {
			const implement = "issue-" + issue.number + "-implement";
			const test = "issue-" + issue.number + "-test";
			const pr = "issue-" + issue.number + "-pr";
			const { run } = await tools.${RUN_MAKE}({
				name: "issue-" + issue.number,
				source: {
					kind: "github_issue",
					repository: "walterra/mock",
					issue: issue.number,
					url: "local://issues/" + issue.number,
				},
				nodes: [
					{ id: implement, kind: "implement", title: "Implement #" + issue.number, dependsOn: [], prompt: issue.body, maxAttempts: 2 },
					{ id: test, kind: "test", title: "Test #" + issue.number, dependsOn: [implement] },
					{ id: pr, kind: "pr", title: "Open PR for #" + issue.number, dependsOn: [test], gate: "human" },
				],
			});
			items.push({ run, issue });
		}

		async function claim(run, kind) {
			const { nodes } = await tools.${RUN_READY}({ run });
			const node = nodes.find((candidate) => candidate.kind === kind);
			if (!node) throw new Error(kind + " node is not ready");
			return await tools.${RUN_CLAIM}({ run, nodeId: node.id });
		}

		// Claim both independent issue branches before finishing either one.
		const implementations = [];
		for (const item of items) {
			const { attempt } = await claim(item.run, "implement");
			implementations.push({ ...item, attempt });
		}
		for (const item of implementations) {
			await tools.${RUN_FINISH}({
				run: item.run,
				attempt: item.attempt.id,
				outcome: "succeeded",
				artifact: {
					kind: "patch",
					uri: "local://patches/" + item.issue.number + "/implement",
					content: "patch for issue " + item.issue.number,
				},
			});
		}
		for (const item of items) {
			const { attempt } = await claim(item.run, "test");
			await tools.${RUN_FINISH}({
				run: item.run,
				attempt: attempt.id,
				outcome: "succeeded",
				artifact: {
					kind: "evidence",
					uri: "local://tests/" + item.issue.number,
					content: "tests passed",
				},
			});
		}

		const approvals = [];
		for (const item of items) {
			const { approval } = await tools.${RUN_REQUEST_APPROVAL}({
				run: item.run,
				kind: "execute",
				nodeId: "issue-" + item.issue.number + "-pr",
				question: "Approve simulated PR for issue #" + item.issue.number + "?",
			});
			approvals.push({ ...item, approval });
		}
		return { approvals };
	`);
	assert.equal(intake.approvals.length, issues.length);
	for (const item of intake.approvals) assert.ok(item.approval.raisedRequest);

	const ann = await owner(t, context);
	for (const item of intake.approvals) await answerAndResolve(item, ann);

	const result = await runCode<SimulationResult>(`
		const items = ${JSON.stringify(intake.approvals)};
		const prs = [];
		for (const item of items) {
			const { nodes } = await tools.${RUN_READY}({ run: item.run });
			const node = nodes.find((candidate) => candidate.kind === "pr");
			if (!node) throw new Error("PR node is not ready after person approval");
			const { attempt } = await tools.${RUN_CLAIM}({ run: item.run, nodeId: node.id });
			const pr = {
				number: 7000 + item.issue.number,
				url: "local://mock-pr/" + item.issue.number,
				title: "Fix #" + item.issue.number + ": " + item.issue.title,
				body: "Simulated PR for issue #" + item.issue.number + ".",
				head: "sdlc/issue-" + item.issue.number,
				base: "main",
				issue: item.issue.number,
				simulated: true,
			};
			await tools.${RUN_FINISH}({
				run: item.run,
				attempt: attempt.id,
				outcome: "succeeded",
				artifact: { kind: "url", uri: pr.url, content: JSON.stringify(pr) },
			});
			const { run: snapshot } = await tools.${RUN_READ}({ run: item.run });
			prs.push({ run: item.run, issue: item.issue, pr, snapshot });
		}
		return { prs };
	`);

	assert.equal(result.prs.length, issues.length);
	const urls = new Set<string>();
	for (const { issue, pr, snapshot } of result.prs) {
		assert.equal(snapshot.status, "completed");
		assert.equal(snapshot.source?.kind, "github_issue");
		assert.equal(snapshot.source?.issue, issue.number);
		assert.equal(snapshot.versions.length, 1);
		assert.equal(snapshot.attempts.length, 3);
		assert.equal(snapshot.artifacts.length, 3);
		assert.equal(snapshot.approvals.length, 1);
		assert.equal(snapshot.approvals[0]?.status, "approved");
		assert.equal(snapshot.approvals[0]?.decidedBy?.kind, "person");
		assert.equal(snapshot.approvals[0]?.decidedBy?.person, ann.person);
		assert.ok(snapshot.events.some((event) => event.type === "approval.approved"));
		assert.ok(snapshot.artifacts.some((artifact) => artifact.kind === "patch"));
		assert.ok(snapshot.artifacts.some((artifact) => artifact.kind === "evidence"));
		const prArtifact = snapshot.artifacts.find((artifact) => artifact.uri === pr.url);
		assert.equal(prArtifact?.kind, "url");
		assert.deepEqual(JSON.parse(prArtifact?.content ?? "{}"), pr);
		assert.ok(pr.url.startsWith("local://mock-pr/"));
		urls.add(pr.url);
	}
	assert.equal(urls.size, issues.length);
	console.log(
		`LOCAL_SIMULATION_RESULT ${JSON.stringify(
			result.prs.map(({ issue, pr, snapshot }) => ({
				issue: issue.number,
				run: snapshot.name,
				status: snapshot.status,
				pr: pr.url,
				artifacts: snapshot.artifacts.length,
				approval: snapshot.approvals[0]?.status,
			})),
		)}`,
	);
});
