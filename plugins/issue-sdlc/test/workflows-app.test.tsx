// Browser coverage for the app-wide SDLC workflows overview and its Home tile: workspace rows and live status,
// search and run links, routed app destinations, empty/loading/error states, restricted readers, and tile registration.
// Run with `npm run test:page`.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { homePath, PageView, usePageView, useRegistry, type ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { HomeParts, type HomeTile } from "@earendil-works/pi-roam/v1/web/home";
import { waitFor } from "@testing-library/dom";
import { RunKind, RunView } from "../contract.ts";
import { WorkflowsTile } from "../home-tile.tsx";
import { WorkflowsApp } from "../plugin.ts";
import { WorkflowsAppView, WorkflowsOverviewContent } from "../workflows-app.tsx";

const NO_ROUTE: ViewRoute<undefined> = { value: undefined, inner: [], go: () => {}, replace: () => {} };
const input = {
	name: "issue",
	nodes: [{ id: "a", kind: "custom", title: "A", dependsOn: [] }],
} as const;

function renderApp(page: ComponentPage) {
	page.render(<WorkflowsAppView root={page.team} path={[]} focus={null} route={NO_ROUTE} />);
}

function CurrentPage() {
	return <PageView current page={usePageView()} />;
}

function HomePartProbe() {
	const parts = useRegistry(HomeParts);
	const present = parts?.get("walterra.sdlc.workflows-tile") !== undefined;
	return <div data-home-workflows-part={present ? "present" : "missing"} />;
}

async function makeRun(page: ComponentPage, name: string, complete = false) {
	const run = await page.make(RunKind, { name, input: { ...input, name } });
	if (complete) {
		const held = withTicks(
			await page.host.get(RunKind.contract, { workspace: page.team, thing: run }, context),
			"write",
		);
		assert.ok(held !== undefined);
		const claimed = await held.claim!({ nodeId: "a", now: 1 }, context);
		await held.finish!({ attempt: claimed.attempt.id, outcome: "succeeded", now: 2 }, context);
	}
	return run;
}

it("lists workspace runs with live status and links to their run views", async () => {
	const page = await componentPage({ as: "participant" });
	const active = await makeRun(page, "Active issue");
	const completed = await makeRun(page, "Completed issue", true);
	renderApp(page);
	await page.loaded();
	await page.screen.findByText("Active issue");
	await page.screen.findByText("Completed issue");
	const status = (run: string) =>
		document.querySelector(`[data-sdlc-workflow-row="${run}"]`)?.getAttribute("data-sdlc-workflow-status");
	assert.equal(status(active), "active");
	assert.equal(status(completed), "completed");
	const link = await page.screen.findByRole("link", { name: /Active issue/ });
	assert.match(link.getAttribute("href") ?? "", new RegExp(active));
	assert.match(link.getAttribute("href") ?? "", new RegExp(RunView));

	const field = await page.screen.findByPlaceholderText("Search workflows");
	await page.user.type(field, "Completed");
	await page.loaded();
	assert.equal(page.screen.queryByText("Active issue"), null);
	assert.ok(await page.screen.findByText("Completed issue"));
	await page.user.clear(field);
	await page.user.type(field, "no such workflow");
	await page.loaded();
	await page.screen.findByText("No workflows match your search.");
});

it("opens the registered app at the current workspace", async () => {
	const page = await componentPage({
		as: "participant",
		address: (world) => `/w/${world.pi}/${world.team}?app=${WorkflowsApp}`,
	});
	await makeRun(page, "Routed workflow");
	page.render(<CurrentPage />);
	await page.loaded();
	await page.screen.findByText("Routed workflow");
});

it("opens the Home tile destination with runs below Pi", async () => {
	const page = await componentPage({ as: "participant", address: `/?app=${WorkflowsApp}` });
	await makeRun(page, "Home workflow");
	page.render(<CurrentPage />);
	await page.loaded();
	await page.screen.findByText("Home workflow");
});

it("shows an empty workspace state", async () => {
	const page = await componentPage({ as: "participant" });
	page.render(<WorkflowsOverviewContent listed={{ kind: "ready", rows: [] }} onQuery={() => {}} query="" />);
	await page.screen.findByText("No SDLC workflows in this workspace.");
});

it("shows a loading state", async () => {
	const page = await componentPage({ as: "participant" });
	page.render(<WorkflowsOverviewContent listed={{ kind: "loading" }} onQuery={() => {}} query="" />);
	await page.screen.findByText("Loading workflows…");
});

it("shows list failures instead of an empty workspace", async () => {
	const page = await componentPage({ as: "participant" });
	page.render(
		<WorkflowsOverviewContent
			listed={{ kind: "failed", error: "The workflow list is down." }}
			onQuery={() => {}}
			query=""
		/>,
	);
	await page.screen.findByText("The workflow list is down.");
	assert.equal(page.screen.queryByText("No SDLC workflows in this workspace."), null);
});

it("does not list runs a reader cannot open", async () => {
	const page = await componentPage({ as: "outsider" });
	await makeRun(page, "Private workflow");
	renderApp(page);
	await page.loaded();
	assert.equal(page.screen.queryByText("Private workflow"), null);
});

it("tells Home the Workflows tile and its app path", async () => {
	const page = await componentPage({});
	const told: (HomeTile | null)[] = [];
	page.render(
		<WorkflowsTile
			onTile={(tile) => {
				told.push(tile);
			}}
		/>,
	);
	await waitFor(() => assert.equal(told.at(-1)?.title, "Workflows"));
	assert.equal(told.at(-1)?.path, homePath([], WorkflowsApp));
});

it("registers the Workflows tile part for Home", async () => {
	const page = await componentPage({});
	page.render(<HomePartProbe />);
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-home-workflows-part]")?.getAttribute("data-home-workflows-part"),
			"present",
		),
	);
});
