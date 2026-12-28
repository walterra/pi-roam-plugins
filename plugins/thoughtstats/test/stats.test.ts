// The pure logic: token estimates and the measured rate.

import assert from "node:assert/strict";
import { it } from "node:test";
import { estimateTokens, rateOf } from "../stats.ts";

it("estimates tokens as a quarter of the characters", () => {
	assert.equal(estimateTokens(""), 0);
	assert.equal(estimateTokens("   \n  "), 0);
	assert.equal(estimateTokens("a"), 1); // any text is at least 1
	assert.equal(estimateTokens("abcd"), 1);
	assert.equal(estimateTokens("a".repeat(400)), 100);
	assert.equal(estimateTokens("a".repeat(402)), 101);
});

it("measures the rate only after the first second", () => {
	assert.equal(rateOf(0, 10_000), undefined);
	assert.equal(rateOf(100, 500), undefined);
	assert.equal(rateOf(100, 1000), 100);
	assert.equal(rateOf(100, 2000), 50);
});
