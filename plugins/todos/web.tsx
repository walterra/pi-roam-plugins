// The tracker on the page: the kind's title and icon, its board view, the cards for the agent's calls, its texts.

import { agentTool, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, requestForm, TaskAltIcon, thingPage, useMessages } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import {
	type CardCall,
	composerPart,
	entryRenderer,
	SessionParts,
	sidePart,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { computed, html, type Signal, type TemplateResult } from "@orditojs/core";
import { DecisionRequest, TodosApp, TrackerKind, TrackerSay, TrackerView } from "./contract.ts";
import { TrackersPane } from "./contract.web.ts";
import { DecisionForm } from "./decision-form.tsx";
import { TodosTile } from "./home-tile.tsx";
import { TodosHome } from "./index-view.tsx";
import { messages } from "./messages.ts";
import { OrditoIsland, type Translate } from "./ordito-island.tsx";
import { todosPlugin } from "./plugin.ts";
import { ComposerChip, SessionChip, TrackersPaneView } from "./session-parts.tsx";
import { TRACKER_READ, TrackerScreen } from "./tracker-view.tsx";

/** A call's argument as the model gave it: a trust boundary, so a wrong type is left out. */
function arg(call: CardCall, name: string): string | number | undefined {
	if (call.args.kind !== "object") return undefined;
	const value = call.args.value[name];
	return typeof value === "string" || typeof value === "number" ? value : undefined;
}

const tool = (verb: string) => agentTool(TrackerKind.name, verb);

type SaidProps = {
	readonly about: string;
	readonly text: string;
	readonly t: Translate;
};

function saidView(props: Signal<SaidProps>): TemplateResult {
	return html`<p data-tracker-said="">
		<strong>${computed(() =>
			props().about.startsWith("d-")
				? props().t("sayAnswer", props().about)
				: props().t("sayComment", props().about),
		)}</strong>
		<br />
		${computed(() => props().text)}
	</p>`;
}

/** A person's comment or answer in the transcript: what it is about, and their words. */
function Said({ about, text }: { readonly about: string; readonly text: string }) {
	const { t } = useMessages(messages);
	return <OrditoIsland props={{ about, text, t: t as unknown as Translate }} view={saidView} />;
}

export default defineFacet((_host, self) => {
	thingPage(self, TrackerKind, {
		title: messages.message("kindTitle"),
		icon: TaskAltIcon,
		views: [
			{
				id: TrackerView,
				title: messages.message("view"),
				area: "main",
				component: TrackerScreen,
				read: TRACKER_READ,
			},
		],
	});
	self.contribute(SessionParts, [
		{ slot: "header", part: todosPlugin.id("chip"), component: SessionChip },
		sidePart({
			token: TrackersPane,
			title: messages.message("panelTitle"),
			icon: TaskAltIcon,
			component: TrackersPaneView,
		}),
	]);
	composerPart(self, { slot: "footer", part: todosPlugin.id("composer-chip"), component: ComposerChip });
	requestForm(self, DecisionRequest, DecisionForm);
	appView(self, { id: TodosApp, title: messages.message("home"), icon: TaskAltIcon, component: TodosHome });
	homePart(self, { slot: "tile", part: todosPlugin.id("tile"), component: TodosTile });
	entryRenderer(self, TrackerSay, ({ entry }) => <Said {...entry.data} />);
	toolCard(self, tool("add"), {
		describe: (call) => {
			const text = arg(call, "text");
			return typeof text === "string"
				? { kind: "edit", verb: messages.message("cardAdded", text), object: text }
				: { kind: "edit", verb: messages.message("cardAdd") };
		},
		summary: (count, place) => ({ message: messages.message("cardPlanned", count, place), count }),
	});
	toolCard(self, tool("split"), {
		describe: (call) => ({ kind: "edit", verb: messages.message("cardSplit", Number(arg(call, "id") ?? 0)) }),
	});
	toolCard(self, tool("check"), {
		describe: (call) => ({ kind: "edit", verb: messages.message("cardChecked", Number(arg(call, "id") ?? 0)) }),
		summary: (count, place) => ({ message: messages.message("cardCheckedTimes", count, place), count }),
	});
	toolCard(self, tool("drop"), {
		describe: (call) => ({ kind: "edit", verb: messages.message("cardDropped", Number(arg(call, "id") ?? 0)) }),
	});
	toolCard(self, tool("reopen"), {
		describe: (call) => ({ kind: "edit", verb: messages.message("cardReopened", Number(arg(call, "id") ?? 0)) }),
	});
	toolCard(self, tool("note"), {
		describe: (call) => ({ kind: "edit", verb: messages.message("cardNoted", Number(arg(call, "id") ?? 0)) }),
	});
	toolCard(self, tool("list"), { describe: () => ({ kind: "read", verb: messages.message("cardList") }) });
	toolCard(self, tool("decide-ask"), {
		describe: (call) => {
			const question = arg(call, "question");
			return typeof question === "string"
				? { kind: "edit", verb: messages.message("cardAsked", question), object: question }
				: { kind: "edit", verb: messages.message("cardAsk") };
		},
	});
	toolCard(self, tool("decide-resolve"), {
		describe: (call) => ({
			kind: "edit",
			verb: messages.message("cardResolved", Number(arg(call, "decision") ?? 0)),
		}),
	});
	toolCard(self, tool("decide-supersede"), {
		describe: (call) => ({
			kind: "edit",
			verb: messages.message("cardSuperseded", Number(arg(call, "decision") ?? 0)),
		}),
	});
	toolCard(self, tool("decide-withdraw"), {
		describe: (call) => ({
			kind: "edit",
			verb: messages.message("cardWithdrew", Number(arg(call, "decision") ?? 0)),
		}),
	});
	self.contribute(Translations, messages.translations);
});
