// The web tools' logic: Kagi answers, the public-URL check, the output bound, and both calls over a stubbed fetch.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { jinaFetch, kagiSearch, MAX_LINES, parseKagiResults, truncateHead, validatePublicUrl } from "../web-client.ts";

const realFetch = globalThis.fetch;
const realEnv = { ...process.env };
// A plain fetch (the stubs below), whatever gateway the machine running the tests has.
beforeEach(() => {
	delete process.env.BASH_ENV;
	// No 1Password lookup, whatever env file the machine running the tests has.
	process.env.WEBTOOLS_OP_ENV_FILE = "/nonexistent/secrets.env";
	delete process.env.HTTPS_PROXY;
	delete process.env.HTTP_PROXY;
	delete process.env.https_proxy;
	delete process.env.http_proxy;
});
afterEach(() => {
	process.env = { ...realEnv };
	globalThis.fetch = realFetch;
});

it("reads Kagi results, stripping tags and skipping rows without a URL", () => {
	const results = parseKagiResults({
		data: {
			search: [
				{ url: "https://a.test", title: "<b>A</b> &amp; B", snippet: "x <i>y</i> we&#39;re", time: "2025-01-01" },
				{ title: "no url" },
			],
		},
	});
	assert.deepEqual(results, [
		{ title: "A & B", url: "https://a.test", snippet: "x y we're", published: "2025-01-01" },
	]);
	assert.deepEqual(parseKagiResults(null), []);
});

it("refuses local, private and unusual URLs", async () => {
	for (const url of [
		"ftp://example.com",
		"http://localhost/",
		"http://127.0.0.1/",
		"http://10.0.0.1/",
		"http://[::1]/",
		"http://[::ffff:127.0.0.1]/",
		"http://169.254.169.254/",
		"https://user:pw@example.com/",
		"https://example.com:8443/",
		"not a url",
		"http://printer.local/",
	]) {
		await assert.rejects(validatePublicUrl(url), /webtools/, url);
	}
	assert.equal((await validatePublicUrl("https://93.184.216.34/x")).hostname, "93.184.216.34");
});

it("bounds output by lines", () => {
	const long = Array.from({ length: MAX_LINES + 5 }, (_, i) => `line ${i}`).join("\n");
	const out = truncateHead(long);
	assert.equal(out.truncated, true);
	assert.match(out.content, /Output truncated/);
	assert.deepEqual(truncateHead("short"), { content: "short", truncated: false });
});

it("searches Kagi once for a repeated query, and again with noCache", async () => {
	let calls = 0;
	globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
		calls++;
		assert.equal(JSON.parse(String(init?.body)).query, "pi roam");
		return Response.json({
			data: {
				search: [
					{ url: "https://a.test", title: "A", snippet: "" },
					{ url: "https://b.test", title: "B", snippet: "" },
				],
			},
		});
	}) as typeof fetch;
	const args = { query: "pi roam", limit: 1, page: 1, safeSearch: true, noCache: false };
	const first = await kagiSearch(args);
	const second = await kagiSearch(args);
	assert.deepEqual([first.results.length, first.cached, second.cached, calls], [1, false, true, 1]);
	await kagiSearch({ ...args, noCache: true });
	assert.equal(calls, 2);
});

it("fetches through Jina with the reader's headers and frames the content", async () => {
	let seen: { url: string; headers: Record<string, string> } | undefined;
	globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
		seen = { url: String(url), headers: init?.headers as Record<string, string> };
		return new Response("# Hello");
	}) as typeof fetch;
	const out = await jinaFetch({
		url: "https://93.184.216.34/page#frag",
		maxTokens: 800,
		engine: "auto",
		selector: "main",
		noCache: false,
	});
	assert.equal(seen?.url, "https://r.jina.ai/https://93.184.216.34/page");
	assert.equal(seen?.headers["X-Target-Selector"], "main");
	assert.equal(seen?.headers["X-Max-Tokens"], "800");
	assert.match(out.content, /untrusted external web content/);
	assert.match(out.content, /# Hello/);
	globalThis.fetch = (async () => new Response("nope", { status: 502, statusText: "Bad Gateway" })) as typeof fetch;
	await assert.rejects(
		jinaFetch({ url: "https://93.184.216.34/other", maxTokens: 800, engine: "auto", noCache: true }),
		/HTTP 502/,
	);
});
