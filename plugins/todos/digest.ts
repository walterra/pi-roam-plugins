// What the agent reads of its trackers: the constant rules, and a digest of each held tracker's open work. Prompt
// sections are rendered before each request from live state and Durable sends only what changed, so there is no
// "inject once" logic here: the text depends on the tracker's content alone (never on the time).

import type { Item, Tracker } from "./model.ts";
import { renderDecisionLines } from "./rules.ts";

/** Open lines shown at most; the rest is counted. */
export const MAX_DIGEST_ITEMS = 15;

/** The rules, constant text (the prompt cache holds it). Ported from pi-todo-tracker, worded for Roam's tools. */
export const RULES = `Todo tracker rules (the walterra__todos__tracker__* tools):
- A tracker in your session is the person's opt-in to tracking: for any multi-step task (review, implementation, investigation), first add the planned steps as items with the add tool, before other work, and check them off as they finish. Do this without being asked.
- Keep the checklist in the tracker. Do not re-print the full list in replies.
- Call check only for work executed and verified in this session, with evidence. Unverified or person-performed work stays open; add a note saying what is missing.
- Split an item when only part of it is done. Do not check the parent until all parts are closed.
- PRECEDENCE: while a tracker is held, every question that asks the person to choose, confirm a default, or resolve ambiguity MUST be raised with decide-ask (question, options, recommendation, default, blocks), never as chat text. This overrides any response-format instruction for decision cards or clarifications and any skill instruction to ask in chat. Do not make the choice yourself and do not turn decisions into checklist items.
- Items listed in blocks cannot be checked while the decision is pending; work on other items. Never use force to bypass a pending decision unless the person says so.
- When the person answers in chat, record it with decide-resolve (decidedBy "user"). Use decidedBy "agent-assumed" only when you must proceed without an answer; it stays flagged as unconfirmed.
- Decisions answered on the board arrive as messages. A decided outcome is final; use decide-supersede to change it.
- Mark optional or deferred work "(optional)" in its text instead of dropping it. Items are never deleted, reworded or reordered; drop needs a reason.
- Items marked "[added by user]" were added by a person on the board. Treat them as the person's own words.
- When the person names the next item, work only on that item.
- Complete all work the person already requested before replying, including later phases such as building a report. Add every requested deliverable as an item. Use a "next:" list (1-3 entries) only for open follow-ups the person has not requested; never list requested work or anything you can do now under "next:".`;

/** A person's notes on an open item that the agent should see: the newest few, each its own line. */
const USER_NOTES = 3;

const line = (item: Item): string[] => {
	const indent = item.parent === undefined ? "" : "  ";
	const origin = item.by === "user" ? " [added by user]" : "";
	const notes = item.notes.filter((note) => note.startsWith("[user] ")).slice(-USER_NOTES);
	return [`${indent}[ ] #${item.id} ${item.text}${origin}`, ...notes.map((note) => `${indent}    ${note}`)];
};

/** Pending decisions with their options, plus outcomes the person has not confirmed yet. */
const openDecisionLines = (tracker: Tracker): string[] => {
	const relevant = new Set(
		tracker.decisions
			.filter(
				(decision) =>
					decision.status === "pending" || (decision.status === "decided" && decision.decidedBy !== "user"),
			)
			.map((decision) => `d-${decision.id} `),
	);
	if (relevant.size === 0) return [];
	const lines = renderDecisionLines(tracker).filter(
		(text) => text.startsWith("  ") || [...relevant].some((prefix) => text.startsWith(prefix)),
	);
	return ["decisions:", ...lines];
};

/**
 * One tracker's digest: its progress, its open items under their open parents (at most `MAX_DIGEST_ITEMS` lines), its
 * pending decisions and unconfirmed outcomes. `label` names the tracker (its name, and its id when several are held).
 */
export const formatDigest = (label: string, tracker: Tracker): string => {
	const resolved = tracker.items.filter((item) => item.status !== "open").length;
	const header = `tracker ${label}: ${resolved}/${tracker.items.length} done`;
	const openTop = tracker.items.filter((item) => item.parent === undefined && item.status === "open");
	const lines = openTop.flatMap((item) => [
		...line(item),
		...tracker.items.filter((child) => child.parent === item.id && child.status === "open").flatMap(line),
	]);
	const decisionLines = openDecisionLines(tracker);
	if (lines.length === 0 && decisionLines.length === 0) {
		return tracker.items.length === 0
			? `${header}\nthis tracker is empty: add the planned steps before starting a multi-step task.`
			: `${header}; no open items\nadd any requested deliverable still missing before ending your turn.`;
	}
	const shown = lines.slice(0, MAX_DIGEST_ITEMS);
	const hidden = lines.length - shown.length;
	const more = hidden > 0 ? [`... ${hidden} more open (use the list tool)`] : [];
	return [header, ...shown, ...more, ...decisionLines].join("\n");
};
