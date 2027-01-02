// Pure GitHub validation and approval text shared by the worker and the isolated server backend.
import type { GitHubPRRequest, GitHubRepository } from "./github-contract.ts";

export const ALLOWED_GITHUB_REPOSITORIES = new Set([
	"walterra/d3-milestones",
	"walterra/eddoapp",
	"walterra/agent-tools",
	"walterra/pi-roam-plugins",
	"walterra/ordito",
	"walterra/orditojs-dev",
]);

export function assertGitHubRepository(repository: string): asserts repository is GitHubRepository {
	if (!ALLOWED_GITHUB_REPOSITORIES.has(repository))
		throw new Error(`github: repository ${repository} is not in the person-approved allowlist`);
}

export function assertGitHubRef(ref: string, label: string): void {
	if (
		ref.length === 0 ||
		ref.length > 200 ||
		ref.startsWith("/") ||
		ref.endsWith("/") ||
		ref.endsWith(".") ||
		ref.includes("..") ||
		ref.includes("@{") ||
		ref.includes("//") ||
		/[\s~^:?*[\\\]]/.test(ref) ||
		Array.from(ref).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) ||
		ref.split("/").some((part) => part === "" || part === "." || part === ".." || part.endsWith(".lock"))
	)
		throw new Error(`github: invalid ${label} ${JSON.stringify(ref)}`);
}

export function assertGitHubPRRequest(data: GitHubPRRequest): void {
	assertGitHubRepository(data.repository);
	assertGitHubRef(data.head, "head branch");
	assertGitHubRef(data.base, "base branch");
	if (data.head !== `sdlc/issue-${data.issue}`)
		throw new Error("github: the head branch must be sdlc/issue-<issue number>");
	if (data.title.trim() === "") throw new Error("github: PR title is empty");
	if (data.body.length > 2000) throw new Error("github: PR body is limited to 2000 characters");
}

/** The exact text shown in the existing SDLC approval request. */
export function githubApprovalQuestion(operation: string, data: GitHubPRRequest): string {
	return `Approve GitHub PR operation ${operation}: ${data.repository}#${data.issue}; ${data.head} -> ${data.base}; title: ${data.title}; patch artifact ${data.patchArtifact}. Body: ${data.body}`;
}
