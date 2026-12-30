// The form of a decision request, in the card under the agent's call, the Inbox and the board: the options and the
// person's own words. An answer is recorded in the tracker as the person's (so the board and the digest have it), then
// given to the request, whose settlement wakes the agent with the answer in words. A decision already recorded (answered
// on another surface meanwhile) still settles the request.

import type { Static } from "@earendil-works/pi-roam/v1";
import { type RequestFormProps, useAction, useThing } from "@earendil-works/pi-roam/v1/web";
import { type DecisionRequest, type TrackerId, TrackerKind } from "./contract.ts";
import { DecisionChoice } from "./decision-choice.tsx";
import { TRACKER_READ } from "./tracker-view.tsx";

type Input = Static<typeof DecisionRequest.input>;
type Answer = Static<typeof DecisionRequest.answer>;

export function DecisionForm({ input, canAnswer, pending, answer, status }: RequestFormProps<Input, Answer>) {
	const action = useAction();
	const hold = useThing(TrackerKind, input.workspace, input.tracker as TrackerId, TRACKER_READ);
	const write = hold.kind === "ready" ? hold.held.can.write : undefined;
	// With Write the tracker records the answer as the person's and settles this request with it (`decideResolve`), so
	// the agent hears of it once; without Write the answer goes to the request alone.
	const choose = async (chosen: string): Promise<boolean> => {
		if (chosen === "") return false;
		if (write !== undefined) {
			const result = await action.run((ctx) => write.decideResolve({ decision: input.decision, chosen }, ctx));
			return result.kind === "done";
		}
		await answer({ decision: input.decision, chosen });
		return true;
	};
	return (
		<div data-tracker-request-form="">
			<DecisionChoice
				decision={input}
				disabled={!canAnswer || status !== "open"}
				onChoose={choose}
				pending={pending}
			/>
		</div>
	);
}
