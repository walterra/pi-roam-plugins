// The pure logic: token estimates and the measured rate.

import assert from "node:assert/strict";
import { it } from "node:test";
import { estimateTokens, RateMeter, rateOf } from "../stats.ts";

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

it("leaves tool-call idle time out of the rate", () => {
	const meter = new RateMeter();
	assert.equal(meter.sample(0, false, true, 0), undefined);
	assert.equal(meter.sample(100, true, true, 1000), 100);
	// The thought stays mounted, but its reveal has ended while the tool call runs.
	assert.equal(meter.sample(100, false, false, 5000), undefined);
	assert.equal(meter.sample(100, false, false, 10_000), undefined);
	// Thinking resumes: the idle gap is not added, and a new rate window starts.
	assert.equal(meter.sample(100, false, true, 11_000), undefined);
	assert.equal(meter.sample(200, true, true, 12_000), 100);
});

it("uses growth and a short timeout when no reveal marker exists", () => {
	const meter = new RateMeter();
	assert.equal(meter.sample(0, false, undefined, 0), undefined);
	assert.equal(meter.sample(100, true, undefined, 500), undefined);
	assert.equal(meter.sample(200, true, undefined, 1000), undefined);
	assert.equal(meter.sample(300, true, undefined, 1500), 300);
	assert.equal(meter.sample(300, false, undefined, 3000), undefined);
});
