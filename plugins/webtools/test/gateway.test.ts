// The gateway: proxy settings read from the file `BASH_ENV` names, and a request that goes through the proxy they name.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { gatewayEnv, parseGatewayEnv, send } from "../gateway.ts";

it("reads only the proxy settings of the file", () => {
	const found = parseGatewayEnv(
		[
			"# comment",
			"export ONECLI_AGENT_TOKEN='secret'",
			"export HTTPS_PROXY='http://x:y@127.0.0.1:1'",
			'export NO_PROXY="a,b"',
			"export SSL_CERT_FILE=/ca.pem",
		].join("\n"),
	);
	assert.deepEqual(found, { HTTPS_PROXY: "http://x:y@127.0.0.1:1", NO_PROXY: "a,b", SSL_CERT_FILE: "/ca.pem" });
});

it("is no gateway where the environment has a proxy, or no file names one", () => {
	const dir = mkdtempSync(join(tmpdir(), "webtools-"));
	const file = join(dir, "agent.env");
	writeFileSync(file, "export HTTP_PROXY='http://127.0.0.1:9'\n");
	assert.deepEqual(gatewayEnv({ BASH_ENV: file }), { HTTP_PROXY: "http://127.0.0.1:9" });
	assert.equal(gatewayEnv({ BASH_ENV: file, HTTPS_PROXY: "http://p" }), undefined);
	assert.equal(gatewayEnv({ BASH_ENV: join(dir, "missing") }), undefined);
	assert.equal(gatewayEnv({}), undefined);
});

it("sends a request through the proxy the file names", async () => {
	const seen: string[] = [];
	const proxy = createServer((request, response) => {
		seen.push(`${request.method} ${request.url}`);
		response.writeHead(201, "Made");
		response.end("through the proxy");
	});
	await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
	const { port } = proxy.address() as { port: number };
	const file = join(mkdtempSync(join(tmpdir(), "webtools-")), "agent.env");
	writeFileSync(file, `export HTTP_PROXY='http://127.0.0.1:${port}'\n`);
	const before = { ...process.env };
	for (const name of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "NO_PROXY", "no_proxy"])
		delete process.env[name];
	process.env.BASH_ENV = file;
	try {
		const response = await send("http://example.invalid/page", { method: "GET" });
		assert.deepEqual([response.status, await response.text()], [201, "through the proxy"]);
		assert.deepEqual(seen, ["GET http://example.invalid/page"]);
	} finally {
		process.env = before;
		proxy.close();
	}
});
