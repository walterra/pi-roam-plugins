// The key lookup: environment first, then 1Password references from the environment or an env file.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { apiKey, opReference, parseEnvFile, resetCredentials } from "../credentials.ts";

const realEnv = { ...process.env };
afterEach(() => {
	process.env = { ...realEnv };
	resetCredentials();
});

it("parses env files", () => {
	assert.deepEqual(parseEnvFile("# c\nA=\"op://V/I/f\"\nexport B=plain # x\nC='q'\n"), {
		A: "op://V/I/f",
		B: "plain",
		C: "q",
	});
});

it("takes a reference from the environment or the env file, and only op:// values", () => {
	const dir = mkdtempSync(join(tmpdir(), "webtools-"));
	const file = join(dir, "secrets.env");
	writeFileSync(file, 'KAGI_API_KEY="op://Private/Kagi/KAGI_API_KEY"\nJINA_API_KEY=literal\n');
	assert.equal(opReference("KAGI_API_KEY", { WEBTOOLS_OP_ENV_FILE: file }), "op://Private/Kagi/KAGI_API_KEY");
	assert.equal(opReference("JINA_API_KEY", { WEBTOOLS_OP_ENV_FILE: file }), undefined);
	assert.equal(
		opReference("KAGI_API_KEY", { KAGI_API_KEY_OP_REF: "op://a/b/c", WEBTOOLS_OP_ENV_FILE: file }),
		"op://a/b/c",
	);
});

it("prefers a plain environment key, and reads a reference through op", async () => {
	process.env.KAGI_API_KEY = "plain";
	assert.equal(await apiKey("KAGI_API_KEY"), "plain");
	resetCredentials();
	const dir = mkdtempSync(join(tmpdir(), "webtools-"));
	const fake = join(dir, "op");
	writeFileSync(fake, '#!/bin/sh\n[ "$1 $2 $3" = "read --no-newline op://V/I/f" ] && printf secret\n', {
		mode: 0o755,
	});
	process.env.OP_BIN = fake;
	process.env.KAGI_API_KEY = "op://V/I/f";
	assert.equal(await apiKey("KAGI_API_KEY"), "secret");
});

it("reports a failing op and has no key when nothing is configured", async () => {
	const dir = mkdtempSync(join(tmpdir(), "webtools-"));
	const fake = join(dir, "op");
	writeFileSync(fake, "#!/bin/sh\necho 'not signed in' >&2\nexit 1\n", { mode: 0o755 });
	process.env.OP_BIN = fake;
	process.env.KAGI_API_KEY_OP_REF = "op://V/I/f";
	delete process.env.KAGI_API_KEY;
	await assert.rejects(apiKey("KAGI_API_KEY"), /1Password.*not signed in/);
	delete process.env.KAGI_API_KEY_OP_REF;
	process.env.WEBTOOLS_OP_ENV_FILE = join(dir, "missing.env");
	resetCredentials();
	assert.equal(await apiKey("KAGI_API_KEY"), undefined);
});
