// Requests through the machine's gateway (OneCLI), which adds the Kagi and Jina credentials to what passes.
//
// OneCLI writes the proxy settings to the file `BASH_ENV` names (`~/.config/onecli/agent.env`), which only bash reads:
// Pi's server and workers inherit `BASH_ENV` but not the proxy variables, so a plain `fetch` here would reach Kagi and
// Jina without credentials. When the proxy variables are not set and that file exports them, a request runs in a
// short-lived `node` process given exactly those variables (`NODE_USE_ENV_PROXY`), so nothing changes for the rest of
// the worker. Anywhere else (no `BASH_ENV`, or the variables set in the environment) the request is a plain `fetch`.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

/** The variables taken from the file: the proxy, its exceptions and the certificates it signs with. */
const NAMES = new Set([
	"HTTPS_PROXY",
	"HTTP_PROXY",
	"https_proxy",
	"http_proxy",
	"NO_PROXY",
	"no_proxy",
	"NODE_EXTRA_CA_CERTS",
	"SSL_CERT_FILE",
]);

/** The file's `export NAME='value'` lines that name a proxy setting. */
export function parseGatewayEnv(file: string): Record<string, string> {
	const found: Record<string, string> = {};
	for (const line of file.split("\n")) {
		const match = line.match(/^export ([A-Za-z_]+)=(?:'([^']*)'|"([^"]*)"|(\S*))\s*$/);
		const name = match?.[1];
		if (name !== undefined && NAMES.has(name)) found[name] = match?.[2] ?? match?.[3] ?? match?.[4] ?? "";
	}
	return found;
}

/** The proxy variables to run a request with, or `undefined` when a plain `fetch` is right. */
export function gatewayEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> | undefined {
	if (env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy) return undefined;
	const path = env.BASH_ENV;
	if (!path) return undefined;
	let text: string;
	try {
		text = readFileSync(path, "utf8");
	} catch {
		return undefined;
	}
	const found = parseGatewayEnv(text);
	return found.HTTPS_PROXY || found.https_proxy || found.HTTP_PROXY || found.http_proxy ? found : undefined;
}

/** `env` without the proxy settings (`NAMES`), so the file's alone say where the request goes. */
function withoutProxy(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	return Object.fromEntries(Object.entries(env).filter(([name]) => !NAMES.has(name)));
}

/** The request process: reads `{ url, method, headers, body }` from stdin, writes `{ status, statusText, body }`. */
const CHILD = `
let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", async () => {
	const { url, method, headers, body } = JSON.parse(input);
	try {
		const response = await fetch(url, { method, headers, body });
		process.stdout.write(JSON.stringify({ status: response.status, statusText: response.statusText, body: await response.text() }));
	} catch (error) {
		process.stdout.write(JSON.stringify({ error: String(error && error.message || error) }));
	}
});
`;

/** A `fetch` that goes through the gateway when the machine has one (see the file's head). */
export async function send(url: string, init: RequestInit & { signal?: AbortSignal }): Promise<Response> {
	const env = gatewayEnv();
	if (env === undefined) return fetch(url, init);
	const request = JSON.stringify({
		url,
		method: init.method ?? "GET",
		headers: init.headers ?? {},
		body: typeof init.body === "string" ? init.body : undefined,
	});
	const output = await new Promise<string>((resolve, reject) => {
		const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "-e", CHILD], {
			env: { ...withoutProxy(process.env), ...env, NODE_USE_ENV_PROXY: "1" },
			stdio: ["pipe", "pipe", "ignore"],
			...(init.signal === undefined ? {} : { signal: init.signal }),
		});
		let out = "";
		child.stdout.setEncoding("utf8");
		child.stdout.on("data", (chunk) => {
			out += chunk;
		});
		child.on("error", reject);
		child.on("close", () => resolve(out));
		child.stdin.end(request);
	});
	let answer: { status?: number; statusText?: string; body?: string; error?: string };
	try {
		answer = JSON.parse(output);
	} catch {
		throw new Error("webtools: the gateway request produced no answer");
	}
	if (answer.error !== undefined || answer.status === undefined) {
		throw new Error(`webtools: the gateway request failed: ${answer.error ?? "no status"}`);
	}
	return new Response(answer.body ?? "", { status: answer.status, statusText: answer.statusText ?? "" });
}
