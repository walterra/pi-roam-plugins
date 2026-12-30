// The tracker kind (`walterra.todos.tracker`): a checklist with decisions, kept by the agents of a session and watched
// by people. Read sees it; Write changes it by the rules of `rules.ts` (evidence to check, a reason to drop, decisions
// that block items) and includes Read. An Editor of a place (a session's agents too) may make one: in a session it is
// that session's, in a project every session below it shares it. Data only: every facet imports it.

import {
	arr,
	bool,
	described,
	editor,
	type IdOf,
	int,
	method,
	obj,
	opt,
	participant,
	SessionId,
	str,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { DecidedBy, DecisionOption, TrackerValue } from "./model.ts";
import { todosPlugin } from "./plugin.ts";

/** A tracker's one view (`walterra.todos.tracker`). */
export const TrackerView = todosPlugin.view("tracker");

const ItemId = int({ min: 1 });
const Text = str({ min: 1, max: 2000 });

/** The ask of a decision, as `decideAsk` and `decideSupersede` take it. */
const Ask = {
	question: described(str({ min: 1, max: 2000 }), "The question for the person."),
	options: described(
		arr(DecisionOption, { min: 2, max: 8 }),
		"At least two options: `key` (short, e.g. A) and `label`.",
	),
	recommendation: opt(described(str(), "The option key you recommend.")),
	default: opt(described(str(), "The option key applied if the person defers.")),
	blocks: opt(described(arr(ItemId), "Item ids that cannot be checked until this is decided.")),
} as const;

/** A tracker: its value, and a method per change. Every method runs the rules in the server's transaction. */
export const TrackerKind = todosPlugin.thing("tracker", {
	version: 1,
	make: { atLeast: editor },
	state: { tracker: TrackerValue },
	methods: {
		/** Adds an item, under the top-level open item `parent` if given. Answers its id. */
		add: method(obj({ text: Text, parent: opt(ItemId) }), obj({ id: int() })),
		/** Adds child items under an open top-level item. Answers their ids. */
		split: method(obj({ id: ItemId, texts: arr(Text, { min: 1, max: 50 }) }), obj({ ids: arr(int()) })),
		/**
		 * Closes an item as done. Needs `evidence` (a person's tick on the board supplies its own) and no open children;
		 * refused while a pending decision blocks the item, unless `force` with a `reason` (a person's tick never waits).
		 */
		check: method(
			obj({ id: ItemId, evidence: opt(str({ max: 2000 })), force: opt(bool()), reason: opt(str({ max: 2000 })) }),
		),
		/** Closes an item as dropped. Needs a `reason` and no open children. */
		drop: method(obj({ id: ItemId, reason: str({ min: 1, max: 2000 }) })),
		/** Opens a closed item again, clearing its evidence and reason. */
		reopen: method(obj({ id: ItemId })),
		/** Appends a note to an item. */
		note: method(obj({ id: ItemId, text: Text })),
		/**
		 * A person's comment on an item: kept as a note, and, for a person asking from `session`, delivered to that
		 * session's agent as their message (it wakes an idle agent). Refused for anyone but a person.
		 */
		comment: method(obj({ id: ItemId, text: Text, session: opt(SessionId) })),
		/** Opens a decision. Answers its number (the `n` of `d-n`). */
		decideAsk: method(obj(Ask), obj({ decision: int() })),
		/** Answers a decision: an option key, or free text. Recorded as chat when an agent calls, board when a person. */
		decideResolve: method(
			obj({
				decision: ItemId,
				chosen: Text,
				decidedBy: opt(DecidedBy),
				rationale: opt(str({ max: 2000 })),
				/** A person's answer on the board, from this session: its agent is told (as for a comment). */
				session: opt(SessionId),
			}),
		),
		/** Records which request asks a person about a decision (raised by the agent that asked it). */
		decideLink: method(obj({ decision: ItemId, request: str({ min: 1, max: 200 }) })),
		/** Replaces a decision by a new one that inherits what it blocks; the old one stays as superseded. */
		decideSupersede: method(obj({ decision: ItemId, ...Ask }), obj({ decision: int() })),
		/** Withdraws a pending decision, with a reason. */
		decideWithdraw: method(obj({ decision: ItemId, reason: str({ min: 1, max: 2000 }) })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["tracker"], atLeast: viewer },
		write: {
			label: messages.message("tickWrite"),
			gives: [
				"read",
				"add",
				"split",
				"check",
				"drop",
				"reopen",
				"note",
				"comment",
				"decideAsk",
				"decideResolve",
				"decideLink",
				"decideSupersede",
				"decideWithdraw",
			],
			atLeast: participant,
		},
	},
});

/** A tracker's id. */
export type TrackerId = IdOf<typeof TrackerKind>;
export const TrackerId = str<TrackerId>();

/** What a person's comment or answer reads as in the session's transcript (`TrackerSay`). */
export type TrackerSayData = {
	readonly tracker: string;
	readonly name: string;
	/** What it is about: an item (`#3 text`) or a decision (`d-2 question`). */
	readonly about: string;
	readonly text: string;
};

/** A person's comment on an item, or answer to a decision, placed in the session's transcript as their message. */
export const TrackerSay = todosPlugin.entry<TrackerSayData>("say");

/**
 * Asks a person to decide (a decision of a tracker): the agent raises it from `decide-ask`, so it shows as a card under
 * the call and in the Inbox of everyone who may answer, also on a phone. Its form (`web.tsx`) records the answer in the
 * tracker as the person's, then answers; the settlement wakes the agent with the answer in words (`toAgent`).
 */
export const DecisionRequest = todosPlugin.request("decision", {
	version: 1,
	input: obj({
		workspace: WorkspaceId,
		tracker: str(),
		name: str(),
		decision: int(),
		question: str(),
		options: arr(DecisionOption),
		recommendation: opt(str()),
		default: opt(str()),
		blocks: arr(int()),
	}),
	answer: obj({ decision: int(), chosen: str({ min: 1, max: 2000 }) }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	title: messages.message("requestTitle"),
	describe: ({ name, decision, question }) => `${name} d-${decision}: ${question}`,
	waiting: "Waiting for the person to decide",
	toAgent: (outcome) => {
		if (outcome.kind !== "resolved") return undefined;
		const answer = outcome.answers?.[0]?.answer;
		if (answer === null || answer === undefined) return undefined;
		return (
			`The person answered d-${answer.decision}: ${answer.chosen}. The tracker records it; if its digest still shows ` +
			`d-${answer.decision} pending, record it with decide-resolve (decidedBy "user").`
		);
	},
});

/** The Todos app (`walterra.todos.home`): every tracker below a place, on Home and under a project. */
export const TodosApp = todosPlugin.app("home");

/** Every tracker of a place and of everything below it, sessions too, the newest first. */
export const AllTrackers = todosPlugin.selection("trackers", {
	kinds: [TrackerKind],
	depth: "everything",
	sort: [{ by: "madeAt", dir: "desc" }],
});
