// The run page: durable progress and the person actions for approvals. Every action goes through the run kind's
// server methods; the page is a view, not a second authorization boundary.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type ThingViewProps, useAction, useRequest } from "@earendil-works/pi-roam/v1/web";
import type { Approval, RunKind } from "./contract.ts";
import { OrditoIsland } from "./ordito-island.tsx";
import { workflowGraphView } from "./workflow-graph-ordito.tsx";

export const RUN_READ = ["run"] as const;
type Props = ThingViewProps<typeof RunKind, typeof RUN_READ>;
type Write = NonNullable<Props["held"]["can"]["write"]>;
type Action = ReturnType<typeof useAction>;

export function RunScreen({ held }: Props) {
	const run = held.data.run;
	const action = useAction(held);
	const pending = run.approvals.filter((approval) => approval.status === "pending");
	return (
		<Stack gap="medium" data-sdlc-run="">
			<Text>{`${run.name} · ${run.status} · graph ${run.currentVersion}`}</Text>
			<Text>{`${run.states.filter((state) => state.status === "running").length} running · ${run.deadLetters.filter((dead) => dead.replayedAt === undefined).length} dead letters`}</Text>
			<OrditoIsland props={run} revision={run.currentVersion} view={workflowGraphView} />
			{pending.length === 0 ? <Text>No pending approvals.</Text> : null}
			{pending.map((approval) => (
				<ApprovalCard approval={approval} write={held.can.write} action={action} key={approval.id} />
			))}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

function ApprovalCard({
	approval,
	write,
	action,
}: {
	readonly approval: Approval;
	readonly write: Write | undefined;
	readonly action: Action;
}) {
	const requestId = approval.request ?? approval.raisedRequest;
	const request = useRequest(requestId as RequestId | undefined);
	const view = request.view;
	const answer = view?.yourAnswer;
	const answerRecord =
		typeof answer === "object" && answer !== null && !Array.isArray(answer)
			? (answer as { decision?: unknown; reason?: unknown })
			: undefined;
	const recorded = answerRecord?.decision;
	const decision =
		recorded === "approved" || recorded === "rejected" || recorded === "withdrawn" ? recorded : undefined;
	const recordedReason = typeof answerRecord?.reason === "string" ? answerRecord.reason : undefined;
	const linked = requestId !== undefined;
	const ready = !linked || (view?.outcome?.kind === "resolved" && decision !== undefined);
	const disabled = (choice: "approved" | "rejected" | "withdrawn") =>
		write === undefined || action.pending || (linked && (!ready || decision !== choice));
	const resolve = (choice: "approved" | "rejected" | "withdrawn") => {
		if (disabled(choice)) return;
		return action.run((ctx) =>
			write?.resolve_approval(
				{
					approval: approval.id,
					decision: choice,
					...(requestId === undefined ? {} : { request: requestId }),
					...(linked && recordedReason !== undefined ? { reason: recordedReason } : {}),
				},
				ctx,
			),
		);
	};
	const requestText = !linked
		? "No request receipt is recorded; direct person resolution is available."
		: view === undefined
			? `Request ${requestId}; loading.`
			: view.outcome?.kind === "resolved"
				? `Request ${requestId}; ${decision === undefined ? "another person answered it" : `recorded ${decision}`}.`
				: `Request ${requestId}; ${view.outcome?.kind ?? "open"}; answer it before resolving.`;
	return (
		<div data-sdlc-approval={approval.id}>
			<Text>{`Approval ${approval.id} (${approval.kind}): ${approval.question}`}</Text>
			<Text>{requestText}</Text>
			<Stack gap="small" direction="row">
				<Button disabled={disabled("approved")} onClick={() => void resolve("approved")} pending={action.pending}>
					Approve
				</Button>
				<Button disabled={disabled("rejected")} onClick={() => void resolve("rejected")} pending={action.pending}>
					Reject
				</Button>
				<Button disabled={disabled("withdrawn")} onClick={() => void resolve("withdrawn")} pending={action.pending}>
					Withdraw
				</Button>
			</Stack>
		</div>
	);
}
