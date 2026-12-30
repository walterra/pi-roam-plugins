// What a person says on the board that the agent should hear: a comment on an item, or an answer to a decision. Placed
// in the session's main conversation as the person's message (an entry of our own kind, `TrackerSay`, for the
// transcript), through the sessions plugin's `SessionControl` as the server, so it starts a turn like any message
// (`steer`: it reaches a run under way). Who said it is the call's principal, never the request. The person must be let
// send to that session's agent (`SessionAccess`, checked as the markdown documents' comments are), and the place must be
// a session; anything else is no delivery, not a refusal, so the note and the answer on the board stand.

import { type Ctx, type Host, type PiRoamPrincipal, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess, WorkspaceKindOf } from "@earendil-works/pi-roam/v1/server";
import { SAID_MAX, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { TrackerSay, type TrackerSayData } from "./contract.ts";

/** The server's host: the input is placed as the server, which alone `SessionControl` admits. */
type ServerHost = Pick<Host<PiRoamPrincipal>, "root">;

/** What the model reads of a person's words: one element naming the tracker and what it is about, all escaped. */
export function sayText(tag: "tracker-comment" | "tracker-answer", say: TrackerSayData): string {
	const head = `tracker="${escaped(say.tracker)}" name="${escaped(say.name)}" about="${escaped(say.about)}"`;
	return `<${tag} ${head}>\n${escaped(say.text)}\n</${tag}>`;
}

/**
 * Tells session `session`'s main agent what the calling person said (`say`), `requestId` making a retry place it once.
 * Answers whether it was delivered: false for a caller who is no person, a place that is no session, or a person who may
 * not send to its agent.
 */
export async function tell(
	host: ServerHost,
	session: SessionId,
	tag: "tracker-comment" | "tracker-answer",
	say: TrackerSayData,
	requestId: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	const principal = ctx.principal;
	if (principal?.kind !== "person") return false;
	const text = sayText(tag, say);
	if ([...text].length > SAID_MAX) return false;
	const place = await ctx.get(WorkspaceKindOf, { workspace: session });
	const kind = await until(place.kind, () => true, ctx).finally(() => place.release());
	if (kind !== SessionWorkspace.name) return false;
	const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(principal) });
	try {
		const now = await until(access.answer, (answer) => answer !== undefined, ctx);
		if (now?.ticks.includes("send") !== true) return false;
		await host.root(
			async (root) =>
				(await root.get(SessionControl, { session })).send(
					{
						text,
						author: { kind: "person", person: principal.person, name: principal.name },
						entry: { kind: TrackerSay.kind, data: say },
						requestId,
						whenBusy: "steer",
					},
					root,
				),
			ctx,
		);
		return true;
	} finally {
		access.release();
	}
}

/** `text` safe inside a double-quoted attribute or an element the model reads. */
function escaped(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
