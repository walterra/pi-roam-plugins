// The tracker's rules, as pure functions on its stored value: evidence to check, a reason to drop, no closing a parent
// with open children, one nesting level, nothing deleted, decisions that block items. Ported from pi-todo-tracker's
// `store.ts` and `decisions.ts`, so the agent and the board answer to the same rules. Each function changes the
// tracker it is given (the transaction's draft) and returns an error text (nothing may be kept then) or undefined.

import type { DecidedBy, DecidedVia, Decision, DecisionOption, Item, Tracker } from "./model.ts";

export const emptyTracker = (): Tracker => ({ nextId: 1, items: [], decisions: [], nextDecisionId: 1, updatedAt: 0 });

export type OpParams = {
	op: "add" | "split" | "check" | "drop" | "reopen" | "note";
	text?: string;
	parent?: number;
	texts?: string[];
	id?: number;
	evidence?: string;
	reason?: string;
	/** check only: proceed although pending decisions block the item; needs `reason`. */
	force?: boolean;
	/** add and split: who the new items are from. */
	by?: "user";
};

/** Top-level items in order, each followed by its children. */
export const orderedItems = (tracker: Tracker): Item[] =>
	tracker.items
		.filter((item) => item.parent === undefined)
		.flatMap((item) => [item, ...tracker.items.filter((child) => child.parent === item.id)]);

export const renderLines = (tracker: Tracker): string[] =>
	orderedItems(tracker).map((item) => {
		const box = item.status === "done" ? "[x]" : item.status === "dropped" ? "[-]" : "[ ]";
		const tail = item.evidence ? ` (${item.evidence})` : item.reason ? ` (dropped: ${item.reason})` : "";
		const indent = item.parent === undefined ? "" : "  ";
		const origin = item.by === "user" ? " [added by user]" : "";
		return `${indent}${box} #${item.id} ${item.text}${origin}${tail}`;
	});

/** Enforces one nesting level: the parent must exist, be open, and be top-level. */
const checkParent = (tracker: Tracker, parentId: number): string | undefined => {
	const parent = tracker.items.find((candidate) => candidate.id === parentId);
	if (!parent) return `parent #${parentId} not found`;
	if (parent.parent !== undefined) return `#${parentId} is already a child; only one nesting level allowed`;
	if (parent.status !== "open") return `parent #${parentId} is not open`;
	return undefined;
};

const newItem = (tracker: Tracker, text: string, parent: number | undefined, by: "user" | undefined): Item => {
	const item: Item = { id: tracker.nextId++, text, status: "open", notes: [] };
	if (parent !== undefined) item.parent = parent;
	if (by !== undefined) item.by = by;
	return item;
};

/** Pending decisions that currently block the item. */
export const blockingDecisions = (tracker: Tracker, itemId: number): Decision[] =>
	tracker.decisions.filter((decision) => decision.status === "pending" && decision.blocks.includes(itemId));

/** Returns an error string, or undefined on success. Changes the tracker. */
export const applyOp = (tracker: Tracker, params: OpParams): string | undefined => {
	if (params.op === "add") {
		if (!params.text) return "text required for add";
		if (params.parent !== undefined) {
			const parentError = checkParent(tracker, params.parent);
			if (parentError) return parentError;
		}
		tracker.items.push(newItem(tracker, params.text, params.parent, params.by));
		return undefined;
	}
	const item = tracker.items.find((candidate) => candidate.id === params.id);
	if (!item) return `item #${params.id} not found`;
	if (params.op === "split") {
		if (!params.texts || params.texts.length === 0) return "texts required for split";
		const parentError = checkParent(tracker, item.id);
		if (parentError) return parentError;
		for (const text of params.texts) tracker.items.push(newItem(tracker, text, item.id, params.by));
		return undefined;
	}
	if (params.op === "check" || params.op === "drop") {
		const openChildren = tracker.items.filter((child) => child.parent === item.id && child.status === "open");
		if (openChildren.length > 0) return `open children: ${openChildren.map((child) => `#${child.id}`).join(", ")}`;
	}
	if (params.op === "check") {
		if (!params.evidence) return "evidence required for check";
		const blockers = blockingDecisions(tracker, item.id);
		if (blockers.length > 0) {
			const ids = blockers.map((decision) => `d-${decision.id}`).join(", ");
			if (!params.force) return `#${item.id} is blocked by pending ${ids}; resolve it, or pass force with a reason`;
			if (!params.reason) return "reason required with force";
			item.notes.push(`forced past ${ids}: ${params.reason}`);
		}
		item.status = "done";
		item.evidence = params.evidence;
		return undefined;
	}
	if (params.op === "drop") {
		if (!params.reason) return "reason required for drop";
		item.status = "dropped";
		item.reason = params.reason;
		return undefined;
	}
	if (params.op === "reopen") {
		const parent = tracker.items.find((candidate) => candidate.id === item.parent);
		if (parent && parent.status !== "open") return `reopen parent #${parent.id} first`;
		item.status = "open";
		delete item.evidence;
		delete item.reason;
		return undefined;
	}
	if (params.op === "note") {
		if (!params.text) return "text required for note";
		item.notes.push(params.text);
		return undefined;
	}
	return "unknown op";
};

// ---- decisions ----

export type AskParams = {
	question?: string;
	options?: DecisionOption[];
	recommendation?: string;
	default?: string;
	blocks?: number[];
};

export type ResolveParams = {
	id?: number;
	/** An option key, or free text for a custom answer. */
	chosen?: string;
	decidedBy?: DecidedBy;
	decidedVia?: DecidedVia;
	rationale?: string;
	/** When it was decided (epoch ms): the caller's clock, so the rule stays pure. */
	now?: number;
};

const OPTION_KEY_PATTERN = /^[A-Za-z0-9_-]{1,16}$/;

const findDecision = (tracker: Tracker, id: number | undefined): Decision | undefined =>
	tracker.decisions.find((decision) => decision.id === id);

const validateOptions = (options: DecisionOption[] | undefined): string | undefined => {
	if (!options || options.length < 2) return "at least 2 options required";
	const keys = new Set<string>();
	for (const option of options) {
		if (!OPTION_KEY_PATTERN.test(option.key)) return `invalid option key "${option.key}"`;
		if (!option.label) return `option ${option.key} needs a label`;
		if (keys.has(option.key)) return `duplicate option key ${option.key}`;
		keys.add(option.key);
	}
	return undefined;
};

const validateAsk = (tracker: Tracker, params: AskParams): string | undefined => {
	if (!params.question) return "question required";
	const optionsError = validateOptions(params.options);
	if (optionsError) return optionsError;
	const keys = (params.options ?? []).map((option) => option.key);
	if (params.recommendation && !keys.includes(params.recommendation))
		return `recommendation ${params.recommendation} is not an option key`;
	if (params.default && !keys.includes(params.default)) return `default ${params.default} is not an option key`;
	for (const itemId of params.blocks ?? []) {
		if (!tracker.items.some((item) => item.id === itemId)) return `blocked item #${itemId} not found`;
	}
	return undefined;
};

const pushDecision = (tracker: Tracker, params: AskParams, supersedes?: number): Decision => {
	const decision: Decision = {
		id: tracker.nextDecisionId++,
		question: params.question ?? "",
		options: params.options ?? [],
		status: "pending",
		blocks: [...new Set(params.blocks ?? [])],
	};
	if (params.recommendation) decision.recommendation = params.recommendation;
	if (params.default) decision.default = params.default;
	if (supersedes !== undefined) decision.supersedes = supersedes;
	tracker.decisions.push(decision);
	return decision;
};

export const askDecision = (tracker: Tracker, params: AskParams): string | undefined => {
	const error = validateAsk(tracker, params);
	if (error) return error;
	pushDecision(tracker, params);
	return undefined;
};

/**
 * Resolves a pending decision. A decision recorded as agent-assumed or default-applied stays resolvable, so the person
 * can confirm or change it; a person's decision is final (supersede instead).
 */
export const resolveDecision = (tracker: Tracker, params: ResolveParams): string | undefined => {
	const decision = findDecision(tracker, params.id);
	if (!decision) return `decision d-${params.id} not found`;
	if (!params.chosen) return "chosen required";
	if (!params.decidedBy) return "decidedBy required";
	if (!params.decidedVia) return "decidedVia required";
	const reopenable = decision.status === "decided" && decision.decidedBy !== "user";
	if (decision.status !== "pending" && !reopenable)
		return `d-${decision.id} is ${decision.status}; supersede it to change the outcome`;
	if (params.decidedBy === "default-applied") {
		if (!decision.default) return `d-${decision.id} has no default`;
		if (params.chosen !== decision.default) return `default-applied must choose ${decision.default}`;
	}
	decision.status = "decided";
	decision.chosen = params.chosen;
	decision.decidedBy = params.decidedBy;
	decision.decidedVia = params.decidedVia;
	decision.decidedAt = params.now ?? 0;
	if (params.rationale) decision.rationale = params.rationale;
	else delete decision.rationale;
	return undefined;
};

/** Marks a decision superseded and opens a replacement that inherits its blocks by default. */
export const supersedeDecision = (tracker: Tracker, params: AskParams & { id?: number }): string | undefined => {
	const old = findDecision(tracker, params.id);
	if (!old) return `decision d-${params.id} not found`;
	if (old.status === "superseded" || old.status === "withdrawn") return `d-${old.id} is already ${old.status}`;
	const next = { ...params, blocks: params.blocks ?? old.blocks };
	const error = validateAsk(tracker, next);
	if (error) return error;
	old.status = "superseded";
	pushDecision(tracker, next, old.id);
	return undefined;
};

export const withdrawDecision = (tracker: Tracker, params: { id?: number; reason?: string }): string | undefined => {
	const decision = findDecision(tracker, params.id);
	if (!decision) return `decision d-${params.id} not found`;
	if (!params.reason) return "reason required for withdraw";
	if (decision.status !== "pending") return `d-${decision.id} is ${decision.status}, not pending`;
	decision.status = "withdrawn";
	decision.rationale = params.reason;
	return undefined;
};

const describeOutcome = (decision: Decision): string => {
	if (decision.status === "decided") {
		const mark = decision.decidedBy === "user" ? "" : ` [${decision.decidedBy}, unconfirmed]`;
		return ` -> ${decision.chosen}${mark}`;
	}
	if (decision.status === "withdrawn") return ` (withdrawn: ${decision.rationale})`;
	if (decision.status === "superseded") return " (superseded)";
	return "";
};

export const renderDecisionLines = (tracker: Tracker): string[] =>
	tracker.decisions.flatMap((decision) => {
		const blocks = decision.blocks.length ? ` blocks ${decision.blocks.map((id) => `#${id}`).join(", ")}` : "";
		const head = `d-${decision.id} [${decision.status}] ${decision.question}${blocks}${describeOutcome(decision)}`;
		if (decision.status !== "pending") return [head];
		const options = decision.options.map((option) => {
			const tags = [
				option.key === decision.recommendation ? "recommended" : "",
				option.key === decision.default ? "default" : "",
			].filter(Boolean);
			return `  ${option.key}: ${option.label}${tags.length ? ` (${tags.join(", ")})` : ""}`;
		});
		return [head, ...options];
	});

/** Items done or dropped, over all items. */
export const progress = (tracker: Tracker): { done: number; total: number } => ({
	done: tracker.items.filter((item) => item.status !== "open").length,
	total: tracker.items.length,
});
