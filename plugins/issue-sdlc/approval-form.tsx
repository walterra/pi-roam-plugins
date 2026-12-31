// The person-facing SDLC approval form. Answering the request and resolving the run are separate authorized writes:
// the request answer proves the decision, and the run method checks that exact answer before linking and resolving.

import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useAction, useThing } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { type RunId, RunKind } from "./contract.ts";
import type { ApprovalRequest } from "./requests.ts";

type RequestInput = Static<typeof ApprovalRequest.input>;
type Answer = Static<typeof ApprovalRequest.answer>;
type Decision = Answer["decision"];
const RUN_ACCESS = [] as const;

export function ApprovalForm(props: RequestFormProps<RequestInput, Answer>) {
	const { input, request, workspace, status, canAnswer, pending, mine, answer } = props;
	const [reason, setReason] = useState("");
	const hold = useThing(RunKind, workspace, input.run as RunId, RUN_ACCESS);
	const write = hold.kind === "ready" ? hold.held.can.write : undefined;
	const action = useAction();
	const open = status === "open";
	const recorded = open ? undefined : mine;

	const decide = async (decision: Decision): Promise<boolean> => {
		if (write === undefined) return false;
		let settled: Answer | null | undefined = recorded;
		if (open) {
			if (!canAnswer || pending) return false;
			settled = { approval: input.approval, decision, ...(reason.trim() === "" ? {} : { reason: reason.trim() }) };
			await answer(settled);
		}
		if (settled == null || settled.decision !== decision) return false;
		const result = await action.run((ctx) =>
			write.resolve_approval(
				{
					approval: input.approval,
					decision,
					...(settled.reason === undefined ? {} : { reason: settled.reason }),
					request,
				},
				ctx,
			),
		);
		return result.kind === "done";
	};

	return (
		<Stack gap="small" data-sdlc-approval-request="">
			<Text>{input.question}</Text>
			{open ? (
				<Input
					aria-label="Approval reason (optional)"
					onValueChange={setReason}
					placeholder="Reason (optional)"
					value={reason}
				/>
			) : null}
			<Stack gap="small" direction="row">
				<Button
					disabled={
						write === undefined ||
						action.pending ||
						(open ? !canAnswer || pending : recorded?.decision !== "approved")
					}
					onClick={() => void decide("approved")}
					pending={action.pending}
				>
					Approve
				</Button>
				<Button
					disabled={
						write === undefined ||
						action.pending ||
						(open ? !canAnswer || pending : recorded?.decision !== "rejected")
					}
					onClick={() => void decide("rejected")}
					pending={action.pending}
				>
					Reject
				</Button>
				<Button
					disabled={
						write === undefined ||
						action.pending ||
						(open ? !canAnswer || pending : recorded?.decision !== "withdrawn")
					}
					onClick={() => void decide("withdrawn")}
					pending={action.pending}
				>
					Withdraw
				</Button>
			</Stack>
			{!open ? (
				<Text>{`Request ${status}${recorded === undefined || recorded === null ? "; another person answered it" : ""}`}</Text>
			) : null}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
