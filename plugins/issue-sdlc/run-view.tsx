// The run page: durable progress and the person actions for approvals. Every action goes through the run kind's
// server methods; the page is a view, not a second authorization boundary.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type ThingViewProps,
	useAction,
	useNarrowViewport,
	useRequest,
} from "@earendil-works/pi-roam/v1/web";
import type { GraphSvgTemplate } from "@orditojs/graph";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Approval, RunKind } from "./contract.ts";
import { OrditoIsland } from "./ordito-island.tsx";
import styles from "./run-view.module.css";
import { nodeDetail, nodeStatus, nodeStatusLine } from "./workflow-graph-model.ts";
import { workflowGraphView } from "./workflow-graph-ordito.tsx";

export const RUN_READ = ["run"] as const;
type Props = ThingViewProps<typeof RunKind, typeof RUN_READ>;
type Write = NonNullable<Props["held"]["can"]["write"]>;
type Action = ReturnType<typeof useAction>;

export function RunScreen({ held }: Props) {
	const run = held.data.run;
	const action = useAction(held);
	const narrow = useNarrowViewport();
	const graphLayout = useRef<HTMLDivElement>(null);
	const [containerWidth, setContainerWidth] = useState<number>();
	useEffect(() => {
		const element = graphLayout.current;
		if (element === null) return;
		const update = () => setContainerWidth(Math.round(element.getBoundingClientRect().width));
		update();
		if (typeof ResizeObserver === "undefined") {
			window.addEventListener("resize", update);
			return () => window.removeEventListener("resize", update);
		}
		const observer = new ResizeObserver(update);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);
	const vertical = narrow || (containerWidth !== undefined && containerWidth < 640);
	const orientation = vertical ? "vertical" : "horizontal";
	const wide = containerWidth !== undefined && containerWidth >= 1100;
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const selectedIdRef = useRef<string | null>(null);
	const handleGraphMount = useCallback((view: GraphSvgTemplate) => {
		const previous = selectedIdRef.current;
		if (previous !== null && view.graph.node(previous) !== undefined) view.graph.select(previous);
		const publish = () => {
			const id = view.graph.selected.peek();
			selectedIdRef.current = id;
			setSelectedId(id);
		};
		publish();
		return view.graph.selected.subscribe(publish);
	}, []);
	const currentNodes = run.versions.find((version) => version.version === run.currentVersion)?.nodes ?? [];
	const selectedNode = currentNodes.find((node) => node.id === selectedId);
	const pendingForSelected =
		selectedNode === undefined
			? 0
			: run.approvals.filter((approval) => approval.nodeId === selectedNode.id && approval.status === "pending")
					.length;
	const pending = run.approvals.filter((approval) => approval.status === "pending");
	const running = run.states.filter((state) => state.status === "running").length;
	const dead = run.deadLetters.filter((dead) => dead.replayedAt === undefined).length;
	return (
		<Stack gap="large" align="stretch" className={styles.run} data-sdlc-run="">
			<header className={styles.header}>
				<div className={styles.heading}>
					<div className={styles.kicker}>SDLC workflow</div>
					<h1 className={styles.title}>{run.name}</h1>
					<div className={styles.meta}>
						Graph {run.currentVersion} · {run.status}
					</div>
				</div>
				<div className={styles.badges}>
					<Badge label={run.status} tone={runTone(run.status)} />
					<Badge label={`${running} running`} tone={running > 0 ? "active" : "neutral"} />
					<Badge label={`${dead} dead letters`} tone={dead > 0 ? "warning" : "neutral"} />
					<Badge label={`${pending.length} pending approvals`} tone={pending.length > 0 ? "warning" : "success"} />
				</div>
			</header>
			<div
				ref={graphLayout}
				className={styles.graphLayout}
				data-sdlc-graph-layout=""
				data-wide={wide ? "true" : "false"}
			>
				<section className={styles.graphPanel} aria-label="Workflow graph">
					<div className={styles.panelHeader}>
						<div>
							<h2 className={styles.panelTitle}>Workflow graph</h2>
							<div className={styles.panelMeta}>View-only · graph {run.currentVersion}</div>
						</div>
						<div className={styles.legend}>
							<span className={styles.legendItem}>
								<span className={styles.legendDot} />
								Select · pan · zoom
							</span>
							<span className={styles.legendItem}>Select for attempt · blocker</span>
						</div>
					</div>
					<div
						className={styles.graphViewport}
						data-sdlc-graph-viewport=""
						data-sdlc-graph-orientation={orientation}
					>
						<OrditoIsland
							props={run}
							revision={`${run.currentVersion}:${orientation}`}
							view={(props) => workflowGraphView(props, orientation)}
							onMount={handleGraphMount}
						/>
					</div>
				</section>
				<aside className={styles.nodeDetails} aria-label="Selected node details" data-sdlc-node-details="">
					{selectedNode === undefined ? (
						<div className={styles.detailsEmpty}>
							Select a node to inspect its status, attempts, blockers, dependencies, and approvals.
						</div>
					) : (
						<>
							<div className={styles.detailsHeader}>
								<div>
									<div className={styles.kicker}>Selected node</div>
									<h2 className={styles.detailsTitle}>{selectedNode.title}</h2>
								</div>
								<Badge
									label={nodeStatus(run, selectedNode.id)}
									tone={nodeTone(nodeStatus(run, selectedNode.id))}
								/>
							</div>
							<dl className={styles.detailsList}>
								<div>
									<dt>Type</dt>
									<dd>
										{selectedNode.kind}
										{selectedNode.gate === "human" ? " · human gate" : ""}
									</dd>
								</div>
								<div>
									<dt>Status</dt>
									<dd>{nodeStatusLine(run, selectedNode.id)}</dd>
								</div>
								<div>
									<dt>Attempt / blocker</dt>
									<dd>{nodeDetail(run, selectedNode.id)}</dd>
								</div>
								<div>
									<dt>Depends on</dt>
									<dd>{selectedNode.dependsOn.length === 0 ? "None" : selectedNode.dependsOn.join(", ")}</dd>
								</div>
								<div>
									<dt>Pending approvals</dt>
									<dd>{pendingForSelected}</dd>
								</div>
							</dl>
						</>
					)}
				</aside>
			</div>
			{pending.length === 0 ? (
				<div className={styles.approvalEmpty}>
					<Text>No pending approvals.</Text>
				</div>
			) : (
				<section className={styles.approvalSection} aria-label="Human approvals">
					<h2 className={styles.approvalHeading}>Human approval</h2>
					{pending.map((approval) => (
						<ApprovalCard approval={approval} write={held.can.write} action={action} key={approval.id} />
					))}
				</section>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

function Badge({ label, tone }: { readonly label: string; readonly tone: string }) {
	return (
		<span className={styles.badge} data-tone={tone}>
			{label}
		</span>
	);
}

function runTone(status: string): string {
	if (status === "completed") return "success";
	if (status === "failed") return "danger";
	if (status === "active") return "active";
	return "neutral";
}

function nodeTone(status: string): string {
	if (status === "succeeded") return "success";
	if (status === "failed") return "danger";
	if (status === "blocked") return "warning";
	if (status === "running" || status === "ready") return "active";
	return "neutral";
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
		<section className={styles.approvalCard} data-sdlc-approval={approval.id}>
			<div
				className={styles.approvalQuestion}
			>{`Approval ${approval.id} (${approval.kind}): ${approval.question}`}</div>
			<div className={styles.approvalRequest}>{requestText}</div>
			<div className={styles.approvalActions}>
				<Button disabled={disabled("approved")} onClick={() => void resolve("approved")} pending={action.pending}>
					Approve
				</Button>
				<Button disabled={disabled("rejected")} onClick={() => void resolve("rejected")} pending={action.pending}>
					Reject
				</Button>
				<Button disabled={disabled("withdrawn")} onClick={() => void resolve("withdrawn")} pending={action.pending}>
					Withdraw
				</Button>
			</div>
		</section>
	);
}
