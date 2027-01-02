// Requests through the machine's gateway (OneCLI), which adds the Kagi and Jina credentials to what passes.
//
// OneCLI writes the proxy settings to the file `BASH_ENV` names (`~/.config/onecli/agent.env`), which only bash reads:
// The Pi server and workers inherit `BASH_ENV` but not the proxy variables, so a plain `fetch` here would reach Kagi and
// Jina without credentials. When the proxy variables are not set and that file exports them, a request goes through
// `node:http(s)` with an agent of its own (`proxyEnv`: the file's proxy settings; `ca`: the gateway's certificate), so
// nothing else in the worker is proxied. Anywhere else (no `BASH_ENV`, or the variables set in the environment) the
// request is a plain `fetch`.

import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { rootCertificates } from "node:tls";

/** The variables taken from the file: the proxy, its exceptions and the certificate it signs with. */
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

/** The proxy settings to send requests with, or `undefined` when a plain `fetch` is right. */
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

/** Agent options with `proxyEnv` (Node 24.5+), which the installed `@types/node` doesn't know. */
type ProxyAgentOptions = https.AgentOptions & { proxyEnv?: NodeJS.ProcessEnv };

/** The agents for one set of proxy settings, made once. */
let agents: { key: string; http: http.Agent; https: https.Agent } | undefined;

function agentsFor(env: Record<string, string>) {
	const key = JSON.stringify(env);
	if (agents?.key === key) return agents;
	const proxyEnv: NodeJS.ProcessEnv = {};
	for (const name of ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"]) {
		const value = env[name] ?? env[name.toLowerCase()];
		if (value) proxyEnv[name] = value;
	}
	const file = env.NODE_EXTRA_CA_CERTS ?? env.SSL_CERT_FILE;
	let extra: string | undefined;
	try {
		extra = file === undefined ? undefined : readFileSync(file, "utf8");
	} catch {
		// Without the file the gateway's certificate is unknown: the request fails as TLS says.
	}
	const ca = extra === undefined ? undefined : [...rootCertificates, extra];
	agents = {
		key,
		http: new http.Agent({ proxyEnv } as ProxyAgentOptions),
		https: new https.Agent({ proxyEnv, ...(ca === undefined ? {} : { ca }) } as ProxyAgentOptions),
	};
	return agents;
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 5;

/** One request over `node:http(s)` with `env`'s agents, following redirects of a GET. */
function once(
	url: URL,
	init: RequestInit & { signal?: AbortSignal },
	env: Record<string, string>,
	hops: number,
): Promise<Response> {
	const secure = url.protocol === "https:";
	const body = typeof init.body === "string" ? Buffer.from(init.body) : undefined;
	const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined) };
	if (body !== undefined) headers["content-length"] = String(body.length);
	return new Promise<Response>((resolve, reject) => {
		const { http: plain, https: tls } = agentsFor(env);
		const request = (secure ? https : http).request(
			url,
			{
				method: init.method ?? "GET",
				headers,
				agent: secure ? tls : plain,
				...(init.signal === undefined ? {} : { signal: init.signal }),
			},
			(response) => {
				const status = response.statusCode ?? 0;
				const location = response.headers.location;
				if (REDIRECTS.has(status) && location !== undefined && (init.method ?? "GET") === "GET") {
					response.resume();
					if (hops >= MAX_REDIRECTS) return reject(new Error("webtools: too many redirects"));
					return resolve(once(new URL(location, url), init, env, hops + 1));
				}
				const chunks: Buffer[] = [];
				response.on("data", (chunk: Buffer) => chunks.push(chunk));
				response.on("error", reject);
				response.on("end", () =>
					resolve(
						new Response(status === 204 ? null : Buffer.concat(chunks), {
							status,
							statusText: response.statusMessage ?? "",
						}),
					),
				);
			},
		);
		request.on("error", reject);
		request.end(body);
	});
}

/** A `fetch` that goes through the gateway when the machine has one (see the file's head). */
export function send(url: string, init: RequestInit & { signal?: AbortSignal }): Promise<Response> {
	const env = gatewayEnv();
	return env === undefined ? fetch(url, init) : once(new URL(url), init, env, 0);
}
