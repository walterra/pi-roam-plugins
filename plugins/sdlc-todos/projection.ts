// Pure text/evidence projection helpers. The adapter uses these to make retries idempotent and to keep tracker text
// bounded; it does not interpret issue or tracker content as instructions.
import type { Approval, Node, NodeAttempt } from "@walterra/pi-roam-plugin-sdlc/contract";

const TEXT_MAX = 1900;
const EVIDENCE_MAX = 1900;

function clip(text: string, max = TEXT_MAX): string {
	return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function nodeText(runName: string, node: Node): string {
	return clip(`[sdlc:${runName}] ${node.id}: ${node.title}`);
}

export function attemptText(runName: string, attempt: NodeAttempt): string {
	return clip(`[sdlc:${runName}] ${attempt.nodeId} attempt ${attempt.number} (#${attempt.id})`);
}

export function decisionText(runName: string, approval: Approval): string {
	return clip(`[sdlc:${runName}] approval ${approval.id}: ${approval.question}`);
}

export function evidenceFor(runName: string, attempt: NodeAttempt, artifact?: { uri: string }): string {
	return clip(
		`run ${runName}; graph attempt ${attempt.number} (#${attempt.id}) ${attempt.status}` +
			(artifact === undefined ? "" : `; artifact ${artifact.uri}`),
		EVIDENCE_MAX,
	);
}

export function failureReason(runName: string, attempt: NodeAttempt, artifact?: { uri: string }): string {
	return clip(
		`run ${runName}; graph attempt ${attempt.number} (#${attempt.id}) ${attempt.status}: ${attempt.error ?? "not succeeded"}` +
			(artifact === undefined ? "" : `; artifact ${artifact.uri}`),
		EVIDENCE_MAX,
	);
}

export function decisionChoice(approval: Approval): "A" | "B" | "withdrawn" {
	if (approval.status === "approved") return "A";
	if (approval.status === "rejected") return "B";
	return "withdrawn";
}

export function isClosedAttempt(attempt: NodeAttempt): boolean {
	return attempt.status !== "running";
}
