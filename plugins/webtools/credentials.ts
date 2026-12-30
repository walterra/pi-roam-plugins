// API keys for Kagi and Jina, in this order: the worker's environment (`KAGI_API_KEY`, `JINA_API_KEY`; a value that is
// itself an `op://` reference is resolved), then a 1Password reference read with the `op` CLI:
//
// - `KAGI_API_KEY_OP_REF` / `JINA_API_KEY_OP_REF`: the reference itself (`op://Vault/Item/field`);
// - else the line `KAGI_API_KEY="op://..."` of an env file: `WEBTOOLS_OP_ENV_FILE`, default `~/.config/secrets.env`
//   (the file `op run --env-file` takes, so one file serves the CLI and Pi Roam).
//
// `op read` may ask for biometric unlock through the 1Password app. A key read is kept in memory for the worker's life;
// a failure is remembered for a minute, so a locked vault doesn't make every call wait for `op`.

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export type KeyName = "KAGI_API_KEY" | "JINA_API_KEY";

const OP_TIMEOUT_MS = 30_000;
const FAILURE_TTL_MS = 60_000;
const OP_FALLBACKS = ["/opt/homebrew/bin/op", "/usr/local/bin/op"];

type Settled = { value: string | undefined; error?: string; expiresAt: number };
const resolved = new Map<string, Settled>();
const pending = new Map<string, Promise<string | undefined>>();

/** The `NAME=value` lines of an env file (`export` and quotes allowed; comments skipped). */
export function parseEnvFile(file: string): Record<string, string> {
	const found: Record<string, string> = {};
	for (const line of file.split("\n")) {
		const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:'([^']*)'|"([^"]*)"|([^\s#]*))/);
		const name = match?.[1];
		if (name !== undefined) found[name] = match?.[2] ?? match?.[3] ?? match?.[4] ?? "";
	}
	return found;
}

/** The 1Password reference configured for `name`, if any. */
export function opReference(name: KeyName, env: NodeJS.ProcessEnv = process.env): string | undefined {
	const direct = env[`${name}_OP_REF`]?.trim();
	if (direct) return direct;
	const path = env.WEBTOOLS_OP_ENV_FILE?.trim() || join(homedir(), ".config", "secrets.env");
	try {
		const value = parseEnvFile(readFileSync(path, "utf8"))[name]?.trim();
		return value?.startsWith("op://") ? value : undefined;
	} catch {
		return undefined;
	}
}

function runOp(bin: string, reference: string, signal?: AbortSignal): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(
			bin,
			["read", "--no-newline", reference],
			{ timeout: OP_TIMEOUT_MS, maxBuffer: 1024 * 1024, ...(signal === undefined ? {} : { signal }) },
			(error, stdout, stderr) => {
				if (error === null) return resolve(stdout.trim());
				const detail = String(stderr).trim().split("\n").pop() ?? "";
				reject(Object.assign(new Error(detail || error.message), { code: (error as NodeJS.ErrnoException).code }));
			},
		);
	});
}

/** `op read reference`, trying `OP_BIN`, `op` on the PATH, then the usual Homebrew locations. */
export async function readFromOp(
	reference: string,
	signal?: AbortSignal,
	env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
	const bins = [env.OP_BIN?.trim(), "op", ...OP_FALLBACKS].filter((bin): bin is string => !!bin);
	let last: unknown;
	for (const bin of bins) {
		try {
			return await runOp(bin, reference, signal);
		} catch (error) {
			if ((error as { code?: unknown }).code !== "ENOENT") throw error;
			last = error;
		}
	}
	throw last instanceof Error ? last : new Error("op not found");
}

async function lookup(name: KeyName, signal?: AbortSignal): Promise<string | undefined> {
	const fromEnv = process.env[name]?.trim();
	if (fromEnv && !fromEnv.startsWith("op://")) return fromEnv;
	const reference = fromEnv || opReference(name);
	if (reference === undefined) return undefined;
	const cached = resolved.get(reference);
	if (cached !== undefined && cached.expiresAt > Date.now()) {
		if (cached.error !== undefined) throw new Error(cached.error);
		return cached.value;
	}
	try {
		const value = await readFromOp(reference, signal);
		resolved.set(reference, { value, expiresAt: Number.POSITIVE_INFINITY });
		return value || undefined;
	} catch (error) {
		const message = `webtools: reading ${name} from 1Password (${reference}) failed: ${
			error instanceof Error ? error.message : String(error)
		}`;
		resolved.set(reference, { value: undefined, error: message, expiresAt: Date.now() + FAILURE_TTL_MS });
		throw new Error(message);
	}
}

/** The key for `name`, or `undefined` when none is configured (the gateway may add it). Throws if 1Password fails. */
export function apiKey(name: KeyName, signal?: AbortSignal): Promise<string | undefined> {
	const existing = pending.get(name);
	if (existing !== undefined) return existing;
	const promise = lookup(name, signal).finally(() => pending.delete(name));
	pending.set(name, promise);
	return promise;
}

/** Forgets what was read, for tests. */
export function resetCredentials(): void {
	resolved.clear();
	pending.clear();
}
