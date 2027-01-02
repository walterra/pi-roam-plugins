// The run page and approval form in a real browser (`componentPage`): direct person resolution, recorded-choice button
// state, a linked request gating run-page resolution, and a genuine request answered through the form. Needs Chrome or
// Chromium (`CHROMIUM_BIN`).
// Run with `npm run test:page`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request, type RequestId, withTicks } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ApprovalForm } from "../approval-form.tsx";
import { type Node, RunKind, RunView } from "../contract.ts";
import { makeApprovalRequest } from "./approval-fixture.node.ts";

const input = { name: "issue", nodes: [{ id: "a", kind: "custom", title: "A", dependsOn: [] }] } as const;

it("resolves an unlinked approval from the run page as a person", async () => {
	const page = await componentPage({ as: "participant" });
	const run = await page.make(RunKind, { name: "issue", input });
	const held = withTicks(
		await page.host.get(RunKind.contract, { workspace: page.team, thing: run }, context),
		"write",
	);
	assert.ok(held !== undefined);
	const { approval } = await held.request_approval!(
		{ kind: "execute", nodeId: "a", question: "Approve this attempt?", now: 1 },
		context,
	);
	page.show(run, RunView);
	await page.screen.findByText(`Approval ${approval.id} (execute): Approve this attempt?`);
	await page.user.click(await page.screen.findByRole("button", { name: "Approve" }));
	await page.screen.findByText("No pending approvals.");
	assert.equal(held.run?.value.approvals[0]?.status, "approved");
	assert.equal(held.run?.value.approvals[0]?.decidedBy?.kind, "person");
});

it("enables only the recorded decision after a request has been answered", async () => {
	const page = await componentPage({ as: "participant" });
	const run = await page.make(RunKind, { name: "issue", input });
	const held = withTicks(
		await page.host.get(RunKind.contract, { workspace: page.team, thing: run }, context),
		"write",
	);
	assert.ok(held !== undefined);
	const { approval } = await held.request_approval!(
		{ kind: "execute", nodeId: "a", question: "Approve this attempt?", now: 1 },
		context,
	);
	page.render(
		<ApprovalForm
			request={"fixture-request" as RequestId}
			workspace={page.team}
			place="test"
			openSheet={() => {}}
			input={{ run, approval: approval.id, question: approval.question }}
			why="test"
			asker="test"
			mine={{ approval: approval.id, decision: "approved" }}
			progress={{ answered: 1, declined: 0, of: 1 }}
			compact={false}
			status="resolved"
			canAnswer={false}
			pending={false}
			failed={false}
			refreshing={false}
			draft={undefined}
			setDraft={() => {}}
			answer={async () => {}}
			decline={async () => {}}
		/>,
	);
	await page.loaded();
	assert.equal((await page.screen.findByRole("button", { name: "Approve" })).hasAttribute("disabled"), false);
	assert.equal((await page.screen.findByRole("button", { name: "Reject" })).hasAttribute("disabled"), true);
	assert.equal((await page.screen.findByRole("button", { name: "Withdraw" })).hasAttribute("disabled"), true);
});

it("enables run-page resolution only after the linked request is answered", async () => {
	const page = await componentPage({ as: "participant" });
	const run = await page.make(RunKind, { name: "issue", input });
	const question = "Approve this attempt?";
	const fixture = await makeApprovalRequest({
		workspace: page.team,
		run,
		person: page.person,
		name: page.name,
		question,
	});
	const held = withTicks(
		await page.host.get(RunKind.contract, { workspace: page.team, thing: run }, context),
		"write",
	);
	assert.ok(held !== undefined);
	await held.link_approval_request!({ approval: fixture.approval.id, request: fixture.request }, context);
	page.show(run, RunView);
	await page.loaded();
	assert.equal((await page.screen.findByRole("button", { name: "Approve" })).hasAttribute("disabled"), true);
	assert.equal((await page.screen.findByRole("button", { name: "Reject" })).hasAttribute("disabled"), true);

	const requestRef = await page.host.get(Request, { request: fixture.request }, context);
	await requestRef.answer!(
		{ answer: { approval: fixture.approval.id, decision: "approved", reason: "looks good" } },
		context,
	);
	await page.loaded();
	assert.equal((await page.screen.findByRole("button", { name: "Approve" })).hasAttribute("disabled"), false);
	assert.equal((await page.screen.findByRole("button", { name: "Reject" })).hasAttribute("disabled"), true);
	await page.user.click(await page.screen.findByRole("button", { name: "Approve" }));
	await page.loaded();
	assert.equal(held.run?.value.approvals[0]?.status, "approved");
});

it("gates a raised request receipt until the person answers it", async () => {
	const page = await componentPage({ as: "participant" });
	const run = await page.make(RunKind, { name: "issue", input });
	const question = "Approve this attempt?";
	const fixture = await makeApprovalRequest({
		workspace: page.team,
		run,
		person: page.person,
		name: page.name,
		question,
		raised: true,
	});
	const held = withTicks(
		await page.host.get(RunKind.contract, { workspace: page.team, thing: run }, context),
		"write",
	);
	assert.ok(held !== undefined);
	page.show(run, RunView);
	await page.loaded();
	assert.equal((await page.screen.findByRole("button", { name: "Approve" })).hasAttribute("disabled"), true);
	assert.equal((await page.screen.findByRole("button", { name: "Reject" })).hasAttribute("disabled"), true);

	const requestRef = await page.host.get(Request, { request: fixture.request }, context);
	await requestRef.answer!(
		{ answer: { approval: fixture.approval.id, decision: "approved", reason: "looks good" } },
		context,
	);
	await page.loaded();
	assert.equal((await page.screen.findByRole("button", { name: "Approve" })).hasAttribute("disabled"), false);
	await page.user.click(await page.screen.findByRole("button", { name: "Approve" }));
	await page.loaded();
	assert.equal(held.run?.value.approvals[0]?.status, "approved");
	assert.equal(held.run?.value.approvals[0]?.request, fixture.request);
	assert.equal(held.run?.value.approvals[0]?.raisedRequest, fixture.request);
});

it("answers a real request and resolves its run approval from the form", async () => {
	const page = await componentPage({ as: "participant" });
	const run = await page.make(RunKind, { name: "issue", input });
	const question = "Approve this attempt?";
	const fixture = await makeApprovalRequest({
		workspace: page.team,
		run,
		person: page.person,
		name: page.name,
		question,
	});
	page.render(
		<ApprovalForm
			request={fixture.request}
			workspace={page.team}
			place="test"
			openSheet={() => {}}
			input={{ run, approval: fixture.approval.id, question }}
			why={question}
			asker="agent"
			mine={undefined}
			progress={{ answered: 0, declined: 0, of: 1 }}
			compact={false}
			status="open"
			canAnswer={true}
			pending={false}
			failed={false}
			refreshing={false}
			draft={undefined}
			setDraft={() => {}}
			answer={async (answer) => {
				const held = await page.host.get(Request, { request: fixture.request }, context);
				await held.answer!({ answer }, context);
			}}
			decline={async () => {}}
		/>,
	);
	await page.loaded();
	await page.user.type(await page.screen.findByPlaceholderText("Reason (optional)"), "looks good");
	await page.user.click(await page.screen.findByRole("button", { name: "Approve" }));
	await page.loaded();

	const runRef = await page.host.get(RunKind.contract, { workspace: page.team, thing: run }, context);
	assert.equal(runRef.run?.value.approvals[0]?.status, "approved");
	assert.equal(runRef.run?.value.approvals[0]?.request, fixture.request);
	assert.equal(runRef.run?.value.approvals[0]?.decidedBy?.person, page.person);
	const requestRef = await page.host.get(Request, { request: fixture.request }, context);
	assert.equal((await requestRef.read!({}, context)).outcome?.kind, "resolved");
});

it("fits graphs to narrow and wide panels without fixed-canvas overflow", async () => {
	const page = await componentPage({
		as: "participant",
		viewport: { width: 1280, height: 900, phone: false },
	});
	const run = await page.make(RunKind, {
		name: "responsive",
		input: {
			name: "responsive",
			nodes: [
				{ id: "implement", kind: "implement", title: "Implement", dependsOn: [] },
				{ id: "test", kind: "test", title: "Test", dependsOn: ["implement"] },
			],
		},
	});
	page.show(run, RunView);
	await page.screen.findByText("Implement");
	const measure = () => {
		const viewport = document.querySelector("[data-sdlc-graph-viewport]");
		const svg = viewport?.querySelector("svg");
		assert.ok(viewport !== null && svg !== null && svg !== undefined);
		const svgBounds = svg.getBoundingClientRect();
		const viewportBounds = viewport.getBoundingClientRect();
		return {
			responsive: svg.getAttribute("data-graph-responsive"),
			svgWidth: svgBounds.width,
			svgHeight: svgBounds.height,
			viewportWidth: viewportBounds.width,
			viewportHeight: viewportBounds.height,
			scrollWidth: viewport.scrollWidth,
			clientWidth: viewport.clientWidth,
			scrollHeight: viewport.scrollHeight,
			clientHeight: viewport.clientHeight,
		};
	};
	const assertFits = async () => {
		await page.loaded();
		await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
		const dimensions = measure();
		assert.equal(dimensions.responsive, "true");
		assert.ok(
			Math.abs(dimensions.svgWidth - dimensions.viewportWidth) <= 2,
			`SVG width ${dimensions.svgWidth} did not fit panel ${dimensions.viewportWidth}`,
		);
		assert.ok(
			Math.abs(dimensions.svgHeight - dimensions.viewportHeight) <= 2,
			`SVG height ${dimensions.svgHeight} did not fit panel ${dimensions.viewportHeight}`,
		);
		assert.ok(dimensions.scrollWidth <= dimensions.clientWidth + 1, "graph has horizontal overflow");
		assert.ok(dimensions.scrollHeight <= dimensions.clientHeight + 1, "graph has vertical overflow");
		return dimensions;
	};
	const orientation = () =>
		document.querySelector("[data-sdlc-graph-orientation]")?.getAttribute("data-sdlc-graph-orientation");
	const nodePositions = () =>
		Array.from(document.querySelectorAll("[data-node-id]")).map((node) => ({
			x: Number(node.querySelector("rect")?.getAttribute("x")),
			y: Number(node.querySelector("rect")?.getAttribute("y")),
		}));
	assert.equal(orientation(), "horizontal");
	assert.ok(new Set(nodePositions().map((position) => position.x)).size > 1);
	const wide = await assertFits();
	await page.setViewport({ width: 390, height: 844, phone: true });
	const narrow = await assertFits();
	assert.equal(orientation(), "vertical");
	const verticalPositions = nodePositions().sort((a, b) => a.y - b.y);
	assert.equal(new Set(verticalPositions.map((position) => position.x)).size, 1);
	assert.ok(verticalPositions[0]!.y < verticalPositions[1]!.y, "phone dependencies must flow downward");
	assert.ok(narrow.svgWidth < wide.svgWidth, "graph did not shrink with its panel");
	const graphTransform = () => document.querySelector("[data-graph-viewport]")?.getAttribute("transform");
	const initialTransform = graphTransform();
	const graphBounds = document.querySelector("[data-sdlc-graph-viewport] svg")?.getBoundingClientRect();
	assert.ok(graphBounds !== null && graphBounds !== undefined);
	const start = { x: graphBounds.left + 12, y: graphBounds.top + 12 };
	await page.user.mouse.move(start);
	await page.user.mouse.down();
	await page.user.mouse.move({ x: start.x + 40, y: start.y + 60 });
	await page.user.mouse.up();
	assert.notEqual(graphTransform(), initialTransform, "phone background drag did not pan the graph");
	const pannedTransform = graphTransform();
	await page.user.mouse.move(start);
	await page.user.mouse.wheel(-120);
	assert.notEqual(graphTransform(), pannedTransform, "phone wheel did not zoom the graph");
	await page.setViewport({ width: 1280, height: 900, phone: false });
	const wideAgain = await assertFits();
	assert.equal(orientation(), "horizontal");
	assert.ok(new Set(nodePositions().map((position) => position.x)).size > 1);
	assert.ok(wideAgain.svgWidth > narrow.svgWidth, "graph did not grow with its panel");

	// A desktop viewport can still contain a narrow run sidebar. The container,
	// not the viewport, must choose the vertical single-column presentation.
	const runElement = document.querySelector<HTMLElement>("[data-sdlc-run]");
	assert.ok(runElement !== null);
	runElement.style.width = "420px";
	await page.loaded();
	await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
	assert.equal(orientation(), "vertical");
	const layout = document.querySelector("[data-sdlc-graph-layout]");
	assert.equal(layout?.getAttribute("data-wide"), "false");
	const panel = document.querySelector("[aria-label='Workflow graph']")?.getBoundingClientRect();
	const details = document.querySelector("[data-sdlc-node-details]")?.getBoundingClientRect();
	assert.ok(panel !== null && panel !== undefined && details !== null && details !== undefined);
	assert.ok(panel.width >= 300, `narrow sidebar graph panel was only ${panel.width}px wide`);
	assert.ok(details.top >= panel.bottom, "details must move below the graph in a narrow sidebar");
});

it("supports touch drag and pinch zoom in vertical phone mode", async () => {
	const page = await componentPage({
		as: "participant",
		viewport: { width: 390, height: 844, phone: true },
	});
	const run = await page.make(RunKind, {
		name: "touch",
		input: {
			name: "touch",
			nodes: [
				{ id: "a", kind: "custom", title: "A", dependsOn: [] },
				{ id: "b", kind: "custom", title: "B", dependsOn: ["a"] },
			],
		},
	});
	page.show(run, RunView);
	await page.screen.findByText("A");
	const svg = document.querySelector("[data-sdlc-graph-viewport] svg");
	assert.ok(svg !== null && svg !== undefined);
	assert.equal(getComputedStyle(svg).touchAction, "none");
	assert.equal(svg.getAttribute("data-graph-pan-zoom"), "true");
	const transform = () => document.querySelector("[data-graph-viewport]")?.getAttribute("transform");
	const bounds = svg.getBoundingClientRect();
	const start = { x: bounds.left + 20, y: bounds.top + 20 };
	const send = (type: string, id: number, x: number, y: number, primary = true) => {
		svg.dispatchEvent(
			new PointerEvent(type, {
				pointerId: id,
				pointerType: "touch",
				isPrimary: primary,
				button: 0,
				buttons: type === "pointerup" || type === "pointercancel" ? 0 : 1,
				clientX: x,
				clientY: y,
				bubbles: true,
				cancelable: true,
			}),
		);
	};
	const settle = async () => {
		await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
	};
	const initial = transform();
	send("pointerdown", 1, start.x, start.y);
	send("pointermove", 1, start.x + 40, start.y + 60);
	send("pointerup", 1, start.x + 40, start.y + 60);
	await settle();
	assert.notEqual(transform(), initial, "touch drag did not pan the vertical graph");
	svg.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true, cancelable: true }));
	await settle();
	assert.equal(transform(), "translate(0 0) scale(1)");

	send("pointerdown", 11, start.x, start.y);
	send("pointerdown", 12, start.x + 100, start.y, false);
	send("pointermove", 11, start.x - 50, start.y);
	send("pointermove", 12, start.x + 150, start.y);
	await settle();
	const pinched = transform();
	assert.ok(pinched !== null && pinched !== undefined);
	const scale = Number(pinched.match(/scale\(([^)]+)\)/)?.[1]);
	assert.ok(scale > 1, `pinch did not zoom the vertical graph: ${pinched}`);
	send("pointerup", 11, start.x - 50, start.y);
	send("pointerup", 12, start.x + 150, start.y, false);
});

it("windows large graphs and retains node DOM identity", async () => {
	const page = await componentPage({ as: "participant" });
	const nodes: Node[] = Array.from({ length: 80 }, (_, index) => ({
		id: `n${index}`,
		kind: "custom",
		title: `Node ${index}`,
		dependsOn: index === 0 ? [] : [`n${index - 1}`],
	}));
	const run = await page.make(RunKind, { name: "large", input: { name: "large", nodes } });
	page.show(run, RunView);
	await page.screen.findByText("Node 0");
	const rendered = document.querySelectorAll("[data-node-id]").length;
	assert.ok(rendered > 0 && rendered < nodes.length, `rendered ${rendered} of ${nodes.length} nodes`);
	assert.equal(page.screen.queryByText("Node 79"), null);
	const first = document.querySelector('[data-node-id="n0"]');
	assert.ok(first !== null);
	await page.user.click(await page.screen.findByRole("button", { name: /Node Node 0/ }));
	await page.screen.findByText("Selected node");
	const held = withTicks(
		await page.host.get(RunKind.contract, { workspace: page.team, thing: run }, context),
		"write",
	);
	assert.ok(held !== undefined);
	await held.claim!({ nodeId: "n0", now: 1 }, context);
	await page.screen.findByText("running · attempt 1");
	assert.equal(document.querySelector('[data-node-id="n0"]'), first);
});

it("renders and updates an interactive workflow graph", async () => {
	const page = await componentPage({ as: "participant" });
	const graphInput = {
		name: "graph",
		nodes: [
			{ id: "implement", kind: "implement", title: "Implement", dependsOn: [] },
			{ id: "test", kind: "test", title: "Test", dependsOn: ["implement"] },
			{ id: "pr", kind: "pr", title: "Open PR", dependsOn: ["test"], gate: "human" },
		],
	} as const;
	const run = await page.make(RunKind, { name: "graph", input: graphInput });
	page.show(run, RunView);
	await page.screen.findByText("Implement");
	await page.screen.findByText("Test");
	await page.screen.findByText("Open PR");
	const runElement = document.querySelector("[data-sdlc-run]");
	assert.ok(runElement !== null);
	assert.equal(getComputedStyle(runElement).alignItems, "stretch");
	const viewport = document.querySelector("[data-sdlc-graph-viewport]");
	const svg = viewport?.querySelector("svg");
	assert.ok(viewport !== null && svg !== null && svg !== undefined);
	assert.equal(svg.getAttribute("data-graph-mode"), "interactive");
	assert.equal(svg.getAttribute("data-graph-windowing"), "true");
	assert.equal(svg.getAttribute("data-graph-pan-zoom"), "true");
	assert.equal(svg.getAttribute("data-graph-responsive"), "true");
	const bounds = svg.getBoundingClientRect();
	assert.ok(bounds.width >= 500, `graph width was ${bounds.width}`);
	assert.ok(bounds.height >= 300, `graph height was ${bounds.height}`);
	assert.ok(Number.parseFloat(getComputedStyle(viewport).height) >= 360);

	const implementControl = await page.screen.findByRole("button", { name: /Node Implement/ });
	await page.user.click(implementControl);
	await page.screen.findByText("Selected node");
	await page.screen.findByText("implement");
	assert.equal(implementControl.getAttribute("data-selected"), "true");

	const held = withTicks(
		await page.host.get(RunKind.contract, { workspace: page.team, thing: run }, context),
		"write",
	);
	assert.ok(held !== undefined);
	const claimed = await held.claim!({ nodeId: "implement", now: 1 }, context);
	await page.screen.findByText("running · attempt 1");
	await held.finish!({ attempt: claimed.attempt.id, outcome: "succeeded", now: 2 }, context);
	await page.screen.findByText("succeeded · attempt 1");

	const transform = () => document.querySelector("[data-graph-viewport]")?.getAttribute("transform");
	const initialTransform = transform();
	implementControl.focus();
	await page.user.keyboard("+");
	assert.notEqual(transform(), initialTransform);
	const zoomedTransform = transform();
	await page.user.keyboard("{Shift>}{ArrowRight}{/Shift}");
	assert.notEqual(transform(), zoomedTransform);
	await page.user.keyboard("0");
	assert.equal(transform(), "translate(0 0) scale(1)");
	await page.user.keyboard("{Escape}");
	await page.screen.findByText(
		"Select a node to inspect its status, attempts, blockers, dependencies, and approvals.",
	);

	const renamed: Node[] = graphInput.nodes.map((node) => ({
		...node,
		title: node.id === "implement" ? "Implement v2" : node.title,
		dependsOn: [...node.dependsOn],
	}));
	await held.adapt!({ nodes: renamed, reason: "Rename", now: 3 }, context);
	await page.screen.findByText("Implement v2");
	assert.equal(page.screen.queryByText("Implement"), null);
});
