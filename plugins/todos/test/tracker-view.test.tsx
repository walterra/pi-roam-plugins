// The board in a page of a real browser on a real Pi (`componentPage`): a Participant adds, ticks, drops and answers
// by the rules; a Viewer only reads. Needs Chrome or Chromium (`CHROMIUM_BIN`). Run with `npm run test:page`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, withTicks } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { TrackerKind, TrackerView } from "../contract.ts";
import { TrackersIndex } from "../index-view.tsx";
import { SessionChip, TrackersPaneView } from "../session-parts.tsx";

const row = (id: number) => document.querySelector<HTMLElement>(`[data-tracker-item="${id}"]`);

it("adds an item as the person's, ticks it and reopens it, and drops another with a reason", async () => {
	const page = await componentPage({ as: "participant" });
	const tracker = await page.make(TrackerKind, { name: "release" });
	page.show(tracker, TrackerView);
	const add = (await page.screen.findByRole("button", { name: "Add" })) as HTMLButtonElement;
	assert.equal(add.disabled, true);
	await page.user.type(await page.screen.findByPlaceholderText("Add an item"), "ship it");
	assert.equal(add.disabled, false);
	await page.user.click(add);
	await waitFor(() => assert.equal(row(1)?.dataset.trackerStatus, "open"));
	assert.match(row(1)?.textContent ?? "", /added by you/);
	for (const name of ["Drop", "Comment", "Sub-item"]) {
		const button = await page.screen.findByRole("button", { name });
		assert.equal(button.getAttribute("data-icon-button"), "");
		assert.ok(button.querySelector("svg"));
		assert.equal(button.textContent?.trim(), "");
	}
	await page.user.click(await page.screen.findByRole("checkbox", { name: /Mark done: ship it/ }));
	await waitFor(() => assert.equal(row(1)?.dataset.trackerStatus, "done"));
	assert.equal(document.querySelector("[data-tracker-progress]")?.getAttribute("data-tracker-progress"), "1/1");
	await page.user.click(await page.screen.findByRole("checkbox", { name: /Reopen: ship it/ }));
	await waitFor(() => assert.equal(row(1)?.dataset.trackerStatus, "open"));
	await page.user.click(await page.screen.findByRole("button", { name: "Drop" }));
	await page.user.type(await page.screen.findByPlaceholderText("Why drop it?"), "not needed");
	await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
	await waitFor(() => assert.equal(row(1)?.dataset.trackerStatus, "dropped"));
	assert.match(row(1)?.textContent ?? "", /dropped: not needed/);
	const reopen = await page.screen.findByRole("button", { name: "Reopen" });
	assert.equal(reopen.getAttribute("data-icon-button"), "");
	assert.ok(reopen.querySelector("svg"));
	assert.equal(reopen.textContent?.trim(), "");
});

it("keeps the ordito host mounted across Pi Roam updates and applies semantic variables", async () => {
	const page = await componentPage({ as: "participant" });
	const tracker = await page.make(TrackerKind, { name: "theme" });
	const held = withTicks(
		await page.host.get(TrackerKind.contract, { workspace: page.team, thing: tracker }, context),
		"write",
	);
	assert.ok(held !== undefined);
	page.show(tracker, TrackerView);
	const input = (await page.screen.findByPlaceholderText("Add an item")) as HTMLInputElement;
	const host = document.querySelector<HTMLElement>("[data-tracker-board]")?.parentElement;
	assert.ok(host);
	assert.equal(host.classList.contains("todos-ordito-view"), true);
	assert.equal(host.style.getPropertyValue("--oc-color-bg"), "var(--semantic-color-background-canvas)");
	await page.user.type(input, "draft");
	await held.add({ text: "server item" }, context);
	await waitFor(() => assert.ok(row(1)));
	assert.equal(document.querySelector("[data-tracker-add]"), input);
	assert.equal(input.value, "draft");
});

it("aligns action icons in fixed columns across open, child, done, and dropped rows", async () => {
	const page = await componentPage({ as: "participant" });
	const tracker = await page.make(TrackerKind, { name: "release" });
	const held = withTicks(
		await page.host.get(TrackerKind.contract, { workspace: page.team, thing: tracker }, context),
		"write",
	);
	assert.ok(held !== undefined);
	await held.add({ text: "parent" }, context);
	await held.add({ text: "child", parent: 1 }, context);
	await held.add({ text: "open" }, context);
	await held.add({ text: "done" }, context);
	await held.check({ id: 4, evidence: "done" }, context);
	await held.add({ text: "dropped one" }, context);
	await held.drop({ id: 5, reason: "demo" }, context);
	await held.add({ text: "dropped two" }, context);
	await held.drop({ id: 6, reason: "demo" }, context);
	page.show(tracker, TrackerView);
	await waitFor(() => assert.ok(row(1) && row(6)));
	const actionX = (id: number, label: string) => {
		const button = row(id)?.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
		assert.ok(button, `missing ${label} action on item ${id}`);
		return button.getBoundingClientRect().x;
	};
	assert.equal(actionX(1, "Drop"), actionX(2, "Drop"));
	assert.equal(actionX(1, "Drop"), actionX(3, "Drop"));
	assert.equal(actionX(1, "Comment"), actionX(2, "Comment"));
	assert.equal(actionX(1, "Comment"), actionX(3, "Comment"));
	assert.equal(actionX(1, "Comment"), actionX(4, "Comment"));
	assert.equal(actionX(1, "Sub-item"), actionX(3, "Sub-item"));
	assert.equal(actionX(5, "Reopen"), actionX(6, "Reopen"));
	assert.notEqual(actionX(1, "Drop"), actionX(1, "Comment"));
	assert.notEqual(actionX(1, "Comment"), actionX(1, "Sub-item"));
	assert.notEqual(actionX(1, "Sub-item"), actionX(5, "Reopen"));
});

it("shows a pending decision, answers it from an option, and ticks past it", async () => {
	const page = await componentPage({ as: "participant" });
	const tracker = await page.make(TrackerKind, { name: "release" });
	const held = withTicks(
		await page.host.get(TrackerKind.contract, { workspace: page.team, thing: tracker }, context),
		"write",
	);
	assert.ok(held !== undefined);
	await held.add({ text: "deploy" }, context);
	await held.decideAsk(
		{
			question: "Where to?",
			options: [
				{ key: "A", label: "staging" },
				{ key: "B", label: "prod" },
			],
			recommendation: "A",
			blocks: [1],
		},
		context,
	);
	page.show(tracker, TrackerView);
	await page.screen.findByText("d-1 · Where to?");
	assert.match(row(1)?.textContent ?? "", /blocked by d-1/);
	await page.user.click(await page.screen.findByRole("button", { name: /^A: staging/ }));
	await waitFor(() => assert.equal(document.querySelector("[data-tracker-decision]"), null));
	assert.doesNotMatch(row(1)?.textContent ?? "", /blocked by/);
});

it("reads only for a Viewer: no add box, no enabled tick or confirmation", async () => {
	const page = await componentPage({ as: "participant" });
	const tracker = await page.make(TrackerKind, { name: "release" });
	const held = withTicks(
		await page.host.get(TrackerKind.contract, { workspace: page.team, thing: tracker }, context),
		"write",
	);
	assert.ok(held !== undefined);
	await held.add({ text: "read only" }, context);
	await held.decideAsk(
		{
			question: "Where?",
			options: [
				{ key: "A", label: "staging" },
				{ key: "B", label: "prod" },
			],
		},
		context,
	);
	await held.decideResolve({ decision: 1, chosen: "A", decidedBy: "agent-assumed" }, context);
	await page.setRole("viewer");
	page.show(tracker, TrackerView);
	await page.screen.findByText("0 of 1 done");
	assert.equal(page.screen.queryByPlaceholderText("Add an item"), null);
	const tick = (await page.screen.findByRole("checkbox", { name: /Mark done: read only/ })) as HTMLInputElement;
	assert.equal(tick.disabled, true);
	assert.equal(page.screen.queryByRole("button", { name: "Confirm" }), null);
});

it("sends a comment on an item through the comment method, from the session it is shown in", async () => {
	const page = await componentPage({ as: "participant" });
	const tracker = await page.make(TrackerKind, { name: "release" });
	const held = withTicks(
		await page.host.get(TrackerKind.contract, { workspace: page.team, thing: tracker }, context),
		"write",
	);
	assert.ok(held !== undefined);
	await held.add({ text: "deploy" }, context);
	page.show(tracker, TrackerView);
	await page.user.click(await page.screen.findByRole("button", { name: "Comment" }));
	await page.user.type(await page.screen.findByPlaceholderText("Your comment for the agent"), "use the blue one");
	await page.user.click(await page.screen.findByRole("button", { name: "Save" }));
	await waitFor(() => assert.match(row(1)?.textContent ?? "", /\[user\] use the blue one/));
	const sent = page.calls.log.filter(({ method }) => method === "comment");
	assert.equal(sent.length, 1);
	assert.deepEqual((sent[0]?.args[0] as { id: number; text: string }).text, "use the blue one");
});

it("shows the session's trackers in the pane and a chip with progress and waiting decisions", async () => {
	const page = await componentPage({ as: "participant" });
	const tracker = await page.make(TrackerKind, { name: "release" });
	const held = withTicks(
		await page.host.get(TrackerKind.contract, { workspace: page.team, thing: tracker }, context),
		"write",
	);
	assert.ok(held !== undefined);
	await held.add({ text: "build" }, context);
	await held.add({ text: "deploy" }, context);
	await held.check({ id: 1, evidence: "built" }, context);
	await held.decideAsk(
		{
			question: "Where?",
			options: [
				{ key: "A", label: "staging" },
				{ key: "B", label: "prod" },
			],
		},
		context,
	);
	const props = { session: sessionOf(page.team), conversation: "main" as never };
	page.render(
		<>
			<SessionChip {...props} />
			<TrackersPaneView
				{...props}
				route={{ value: undefined, inner: [], go: () => {}, replace: () => {} } as never}
			/>
		</>,
	);
	await waitFor(() =>
		assert.match(document.querySelector("[data-tracker-chip]")?.textContent ?? "", /1\/2.*1 decision/),
	);
	await page.screen.findByText("d-1 · Where?");
	assert.ok(row(2));
});

it("lists every tracker below a place with its progress and the decisions waiting, filtered by name", async () => {
	const page = await componentPage({ as: "participant" });
	const release = await page.make(TrackerKind, { name: "release" });
	await page.make(TrackerKind, { name: "docs" });
	const held = withTicks(
		await page.host.get(TrackerKind.contract, { workspace: page.team, thing: release }, context),
		"write",
	);
	assert.ok(held !== undefined);
	await held.add({ text: "build" }, context);
	await held.add({ text: "deploy" }, context);
	await held.check({ id: 1, evidence: "built" }, context);
	await held.decideAsk(
		{
			question: "Where?",
			options: [
				{ key: "A", label: "staging" },
				{ key: "B", label: "prod" },
			],
		},
		context,
	);
	page.render(<TrackersIndex workspace={page.team} />);
	const rowOf = (name: string) =>
		[...document.querySelectorAll<HTMLElement>("[data-tracker-row]")].find((element) =>
			element.textContent?.includes(name),
		);
	await waitFor(() => assert.match(rowOf("release")?.textContent ?? "", /1 of 2 done · 1 decision waiting/));
	assert.ok(rowOf("docs"));
	const link = rowOf("release")?.querySelector<HTMLAnchorElement>("a");
	assert.equal(new URL(link?.href ?? "http://localhost").searchParams.get("view"), TrackerView);
	await page.user.type(await page.screen.findByPlaceholderText("Filter by name"), "rel");
	await waitFor(() => assert.equal(rowOf("docs"), undefined));
	assert.ok(rowOf("release"));
});
