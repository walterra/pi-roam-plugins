// GitHub access is confined to the server. Reads use gh's read-only API; writes are a separate operation that the
// server invokes only after the exact person approval has been verified. No token is read, logged or returned here.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GitHubIssue, GitHubPR, GitHubPRRequest, GitHubRepository } from "./github-contract.ts";
import { assertGitHubPRRequest, assertGitHubRepository } from "./github-shared.ts";

export {
	ALLOWED_GITHUB_REPOSITORIES,
	assertGitHubPRRequest,
	assertGitHubRef,
	assertGitHubRepository,
	githubApprovalQuestion,
} from "./github-shared.ts";

export interface GitHubBackend {
	listIssues(input: {
		repository: GitHubRepository;
		state?: "open" | "closed" | "all";
		limit?: number;
	}): Promise<GitHubIssue[]>;
	getIssue(input: { repository: GitHubRepository; issue: number }): Promise<GitHubIssue>;
	createPR(input: GitHubPRRequest & { patch: string }): Promise<GitHubPR>;
}

type CommandResult = { stdout: string; stderr: string };

/** Redacts credentials and keeps raw CLI output out of agent-visible errors. */
export function safeGitHubError(error: unknown): string {
	const token = process.env.GH_TOKEN?.trim();
	let text = error instanceof Error ? error.message : String(error);
	if (token) text = text.split(token).join("[redacted]");
	text = text
		.replace(/gh[pousr]_[A-Za-z0-9]+/g, "[redacted]")
		.replace(/github_pat_[A-Za-z0-9_]+/g, "[redacted]")
		.replace(/op:\/\/\S+/g, "[redacted]")
		.replace(/authorization:\s*\S+/gi, "authorization: [redacted]");
	return text.slice(0, 4000);
}

function issueFromApi(value: unknown): GitHubIssue {
	if (typeof value !== "object" || value === null) throw new Error("github: invalid issue response");
	const row = value as Record<string, unknown>;
	const user = typeof row.user === "object" && row.user !== null ? (row.user as Record<string, unknown>) : {};
	if (typeof row.number !== "number" || typeof row.title !== "string" || typeof row.html_url !== "string")
		throw new Error("github: invalid issue response");
	return {
		number: row.number,
		title: row.title,
		body: typeof row.body === "string" ? row.body : "",
		url: row.html_url,
		author: typeof user.login === "string" ? user.login : "unknown",
		association: typeof row.author_association === "string" ? row.author_association : "NONE",
	};
}

function prFromApi(value: unknown, requested: GitHubPRRequest): GitHubPR {
	if (typeof value !== "object" || value === null) throw new Error("github: invalid PR response");
	const row = value as Record<string, unknown>;
	if (
		typeof row.number !== "number" ||
		typeof row.url !== "string" ||
		typeof row.title !== "string" ||
		row.title !== requested.title ||
		!row.url.startsWith(`https://github.com/${requested.repository}/pull/`) ||
		row.headRefName !== requested.head ||
		row.baseRefName !== requested.base
	)
		throw new Error("github: PR response does not match the approved operation");
	return { number: row.number, url: row.url, title: row.title, head: requested.head, base: requested.base };
}

/** The real gh/git backend. It is only called by the server after operation authorization. */
export class GhBackend implements GitHubBackend {
	private async run(
		command: string,
		args: string[],
		cwd?: string,
		env: NodeJS.ProcessEnv = {},
	): Promise<CommandResult> {
		// The server does not inherit the login shell's OneCLI variables. Load that environment only in this
		// server-side child, using positional arguments so no agent-provided text becomes shell code.
		const oneCli = process.platform !== "win32";
		const executable = oneCli ? "/bin/bash" : command;
		const commandArgs = oneCli
			? [
					"--noprofile",
					"--norc",
					"-c",
					'if [ -f "$BASH_ENV" ]; then . "$BASH_ENV"; elif [ -f /home/pi/.config/onecli/agent.env ]; then . /home/pi/.config/onecli/agent.env; fi; exec "$@"',
					"bash",
					command,
					...args,
				]
			: args;
		return new Promise<CommandResult>((resolve, reject) => {
			execFile(
				executable,
				commandArgs,
				{
					cwd,
					timeout: 120_000,
					maxBuffer: 10 * 1024 * 1024,
					env: { ...process.env, ...env, GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0" },
				},
				(error, stdout, stderr) => {
					if (error !== null) return reject(new Error(safeGitHubError(error)));
					resolve({ stdout, stderr });
				},
			);
		});
	}

	async listIssues({
		repository,
		state = "open",
		limit = 30,
	}: {
		repository: GitHubRepository;
		state?: "open" | "closed" | "all";
		limit?: number;
	}): Promise<GitHubIssue[]> {
		assertGitHubRepository(repository);
		const { stdout } = await this.run("gh", ["api", `repos/${repository}/issues?state=${state}&per_page=${limit}`]);
		const rows: unknown = JSON.parse(stdout);
		if (!Array.isArray(rows)) throw new Error("github: invalid issue list response");
		return rows
			.filter((row) => typeof row === "object" && row !== null && !("pull_request" in row))
			.map(issueFromApi);
	}

	async getIssue({ repository, issue }: { repository: GitHubRepository; issue: number }): Promise<GitHubIssue> {
		assertGitHubRepository(repository);
		const { stdout } = await this.run("gh", ["api", `repos/${repository}/issues/${issue}`]);
		const row: unknown = JSON.parse(stdout);
		if (typeof row === "object" && row !== null && "pull_request" in row)
			throw new Error("github: the requested item is a pull request, not an issue");
		const result = issueFromApi(row);
		if (result.number !== issue) throw new Error("github: issue response does not match the requested issue");
		return result;
	}

	private async existingPR(input: GitHubPRRequest & { patch: string }): Promise<GitHubPR | undefined> {
		const { stdout } = await this.run("gh", [
			"pr",
			"list",
			"--repo",
			input.repository,
			"--head",
			input.head,
			"--base",
			input.base,
			"--state",
			"all",
			"--json",
			"url,number,title,headRefName,baseRefName,body",
		]);
		const rows: unknown = JSON.parse(stdout);
		if (!Array.isArray(rows)) throw new Error("github: invalid PR list response");
		const matches = rows.filter((row) => {
			if (typeof row !== "object" || row === null) return false;
			const candidate = row as Record<string, unknown>;
			return candidate.headRefName === input.head && candidate.baseRefName === input.base;
		});
		if (matches.length === 0) return undefined;
		const exact = matches.find(
			(row) =>
				(row as Record<string, unknown>).title === input.title &&
				(row as Record<string, unknown>).body === input.body,
		);
		if (exact === undefined) throw new Error("github: the head branch already has a different PR");
		return prFromApi(exact, input);
	}

	private async approvedTree(clone: string, base: string, patch: string, index: string): Promise<string> {
		const env = { GIT_INDEX_FILE: index };
		await this.run("git", ["-C", clone, "read-tree", base], undefined, env);
		await this.run("git", ["-C", clone, "apply", "--cached", patch], undefined, env);
		return (await this.run("git", ["-C", clone, "write-tree"], undefined, env)).stdout.trim();
	}

	private async remoteHeadTree(clone: string, head: string): Promise<string | undefined> {
		const { stdout } = await this.run("git", ["-C", clone, "ls-remote", "--heads", "origin", `refs/heads/${head}`]);
		if (stdout.trim() === "") return undefined;
		await this.run("git", ["-C", clone, "fetch", "origin", `refs/heads/${head}`]);
		const commit = (await this.run("git", ["-C", clone, "rev-parse", "FETCH_HEAD"])).stdout.trim();
		return (await this.run("git", ["-C", clone, "rev-parse", `${commit}^{tree}`])).stdout.trim();
	}

	async createPR(input: GitHubPRRequest & { patch: string }): Promise<GitHubPR> {
		assertGitHubPRRequest(input);
		if (process.env.SDLC_GITHUB_ALLOW_REAL === "0")
			throw new Error("github: real writes are disabled by SDLC_GITHUB_ALLOW_REAL=0");
		const existing = await this.existingPR(input);
		if (input.patch.trim() === "") throw new Error("github: the approved patch is empty");
		const work = await mkdtemp(join(tmpdir(), "sdlc-github-"));
		const clone = join(work, "repo");
		const patch = join(work, "change.patch");
		try {
			await writeFile(patch, input.patch, "utf8");
			await this.run("gh", ["repo", "clone", input.repository, clone]);
			await this.run("git", ["-C", clone, "fetch", "origin", input.base]);
			const base = (await this.run("git", ["-C", clone, "rev-parse", "FETCH_HEAD"])).stdout.trim();
			const remoteTree = await this.remoteHeadTree(clone, input.head);
			const approvedTree = await this.approvedTree(clone, base, patch, join(work, "approved-index"));
			if (remoteTree !== undefined) {
				// A previous attempt may have pushed the branch but failed before opening the PR. Reuse it only
				// when its complete tree is exactly the approved patch applied to the approved base.
				if (remoteTree !== approvedTree)
					throw new Error("github: the existing head branch does not match the approved patch");
			} else if (existing === undefined) {
				await this.run("git", ["-C", clone, "checkout", "-b", input.head, base]);
				await this.run("git", ["-C", clone, "apply", patch]);
				await this.run("git", ["-C", clone, "add", "-A"]);
				await this.run("git", [
					"-C",
					clone,
					"-c",
					"user.name=Pi SDLC",
					"-c",
					"user.email=sdlc@localhost",
					"commit",
					"-m",
					input.title,
				]);
				await this.run("git", ["-C", clone, "push", "origin", `HEAD:refs/heads/${input.head}`]);
			} else {
				throw new Error("github: cannot verify an existing PR without its head branch");
			}
			if (existing !== undefined) return existing;
			// Older gh versions do not support `pr create --json`; list the exact PR afterwards instead.
			await this.run("gh", [
				"pr",
				"create",
				"--repo",
				input.repository,
				"--head",
				input.head,
				"--base",
				input.base,
				"--title",
				input.title,
				"--body",
				input.body,
			]);
			const created = await this.existingPR(input);
			if (created === undefined) throw new Error("github: the PR was not found after creation");
			const finalRemoteTree = await this.remoteHeadTree(clone, input.head);
			if (finalRemoteTree !== approvedTree)
				throw new Error("github: the PR head branch does not match the approved patch");
			return created;
		} finally {
			await rm(work, { recursive: true, force: true });
		}
	}
}

/** Credential-free backend for tests and local simulation. It never calls gh or git. */
export class MockGitHubBackend implements GitHubBackend {
	readonly calls: (GitHubPRRequest & { patch: string })[] = [];
	private readonly issues: GitHubIssue[];
	constructor(issues: GitHubIssue[] = []) {
		this.issues = issues;
	}

	async listIssues({
		repository,
		state = "open",
		limit = 30,
	}: {
		repository: GitHubRepository;
		state?: "open" | "closed" | "all";
		limit?: number;
	}): Promise<GitHubIssue[]> {
		assertGitHubRepository(repository);
		void state;
		return this.issues.filter((issue) => issue.url.includes(repository)).slice(0, limit);
	}

	async getIssue({ repository, issue }: { repository: GitHubRepository; issue: number }): Promise<GitHubIssue> {
		assertGitHubRepository(repository);
		const found = this.issues.find((candidate) => candidate.number === issue && candidate.url.includes(repository));
		if (found === undefined) throw new Error(`github: issue ${issue} not found in the mock`);
		return found;
	}

	async createPR(input: GitHubPRRequest & { patch: string }): Promise<GitHubPR> {
		assertGitHubPRRequest(input);
		this.calls.push(input);
		return {
			number: 9000 + input.issue,
			url: `local://mock-pr/${input.repository}/${input.issue}`,
			title: input.title,
			head: input.head,
			base: input.base,
		};
	}
}

let backend: GitHubBackend = new GhBackend();

/** Test-only injection; production uses the server-side GhBackend. */
export function setGitHubBackendForTests(next: GitHubBackend): void {
	backend = next;
}

export function resetGitHubBackendForTests(): void {
	backend = new GhBackend();
}

export function gitHubBackend(): GitHubBackend {
	if (process.env.SDLC_GITHUB_BACKEND === "mock") {
		const raw = process.env.SDLC_GITHUB_MOCK_ISSUES ?? "[]";
		const issues: unknown = JSON.parse(raw);
		if (!Array.isArray(issues)) throw new Error("github: SDLC_GITHUB_MOCK_ISSUES must be an array");
		return new MockGitHubBackend(issues as GitHubIssue[]);
	}
	return backend;
}
