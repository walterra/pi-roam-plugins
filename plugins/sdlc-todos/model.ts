// The adapter's small projection index. It stores links and a sync cursor, not a second workflow graph.
import {
	arr,
	editor,
	int,
	method,
	nul,
	obj,
	opt,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import type { RunId as SdlcRunId } from "@walterra/pi-roam-plugin-sdlc/contract";
import type { TrackerId as TodoTrackerId } from "@walterra/pi-roam-plugin-todos/contract";
import { messages } from "./messages.ts";
import { sdlcTodosPlugin } from "./plugin.ts";

// These are the public id schemas, not the other plugins' contract handles. Keeping the handles out of this
// facet lets the installed adapter bundle without a second Chord module instance; the worker gets the real
// kinds from the harness registry instead.
export type RunId = SdlcRunId;
export const RunId = str<RunId>();
export type TrackerId = TodoTrackerId;
export const TrackerId = str<TrackerId>();

export const NodeLink = obj({
	nodeId: str({ min: 1, max: 200 }),
	item: int({ min: 1 }),
	status: opt(str({ max: 100 })),
});
export type NodeLink = Static<typeof NodeLink>;

export const AttemptLink = obj({
	attempt: int({ min: 1 }),
	nodeId: str({ min: 1, max: 200 }),
	item: int({ min: 1 }),
	status: opt(str({ max: 100 })),
});
export type AttemptLink = Static<typeof AttemptLink>;

export const DecisionLink = obj({
	approval: int({ min: 1 }),
	decision: int({ min: 1 }),
	status: opt(str({ max: 100 })),
});
export type DecisionLink = Static<typeof DecisionLink>;

export const AdapterInput = obj({
	run: RunId,
	tracker: TrackerId,
});
export type AdapterInput = Static<typeof AdapterInput>;

export const AdapterValue = obj({
	run: RunId,
	tracker: TrackerId,
	nodes: arr(NodeLink, { max: 1000 }),
	attempts: arr(AttemptLink, { max: 10_000 }),
	decisions: arr(DecisionLink, { max: 5000 }),
	lastEvent: int({ min: 0 }),
});
export type AdapterValue = Static<typeof AdapterValue>;

/** A projection index thing; its value is started by the make hook and changed only by record. */
export const AdapterKind = sdlcTodosPlugin.thing("adapter", {
	version: 1,
	make: { atLeast: editor },
	input: AdapterInput,
	state: { adapter: AdapterValue },
	methods: {
		record: method(
			obj({
				nodes: arr(NodeLink),
				attempts: arr(AttemptLink),
				decisions: arr(DecisionLink),
				lastEvent: int({ min: 0 }),
			}),
			nul(),
		),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["adapter"] as const, atLeast: viewer },
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "record"] as const,
			atLeast: participant,
		},
	},
});

export type AdapterId = import("@earendil-works/pi-roam/v1").IdOf<typeof AdapterKind>;
export const AdapterId = str<AdapterId>();

export function emptyAdapter(): AdapterValue {
	return {
		run: "empty-run" as RunId,
		tracker: "empty-tracker" as TrackerId,
		nodes: [],
		attempts: [],
		decisions: [],
		lastEvent: 0,
	};
}
