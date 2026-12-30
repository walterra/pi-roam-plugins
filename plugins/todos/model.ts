// A tracker's stored shape: its items and decisions, one value per tracker thing. Data only: every facet imports it.
// The rules that change it are `rules.ts`'s (pure functions on this shape, ported from pi-todo-tracker).

import { arr, num, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";

/** An item's state: closed items stay in the list, never deleted. */
export const ItemStatus = oneOf("open", "done", "dropped");

/** One checklist item; `parent` nests it under a top-level item (one level only). */
export const Item = obj({
	id: num(),
	text: str(),
	status: ItemStatus,
	parent: opt(num()),
	/** Who added it, when not the agent: set for a person's item. */
	by: opt(oneOf("user")),
	/** What was run or seen when it was checked. */
	evidence: opt(str()),
	/** Why it was dropped. */
	reason: opt(str()),
	notes: arr(str()),
});
export type Item = Static<typeof Item>;

export const DecisionStatus = oneOf("pending", "decided", "superseded", "withdrawn");

export const DecisionOption = obj({
	key: str(),
	label: str(),
	pros: opt(str()),
	cons: opt(str()),
});
export type DecisionOption = Static<typeof DecisionOption>;

/** Who made a decision: a person, the agent proceeding without an answer, or a default applied for the person. */
export const DecidedBy = oneOf("user", "agent-assumed", "default-applied");
export type DecidedBy = Static<typeof DecidedBy>;

/** Where a decision was answered: in the chat (through the agent), or on the board by a person. */
export const DecidedVia = oneOf("chat", "web-ui");
export type DecidedVia = Static<typeof DecidedVia>;

/** A question with options that can block items: its own record, not a checklist item. */
export const Decision = obj({
	id: num(),
	question: str(),
	options: arr(DecisionOption),
	recommendation: opt(str()),
	default: opt(str()),
	status: DecisionStatus,
	chosen: opt(str()),
	decidedBy: opt(DecidedBy),
	decidedVia: opt(DecidedVia),
	decidedAt: opt(num()),
	rationale: opt(str()),
	/** Item ids that cannot be checked while this decision is pending. */
	blocks: arr(num()),
	supersedes: opt(num()),
	/** The Roam request that asks a person this (its card and Inbox row), while the agent has raised one. */
	request: opt(str()),
});
export type Decision = Static<typeof Decision>;

/** A tracker's whole value. */
export const TrackerValue = obj({
	nextId: num(),
	items: arr(Item),
	decisions: arr(Decision),
	nextDecisionId: num(),
	updatedAt: num(),
});
export type Tracker = Static<typeof TrackerValue>;

/** What a tracker is until its first change. */
export const EMPTY_TRACKER: Tracker = { nextId: 1, items: [], decisions: [], nextDecisionId: 1, updatedAt: 0 };
