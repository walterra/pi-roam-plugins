// The pure logic of the stats: token estimates and the measured rate. No DOM here, so the tests read it directly.

/**
 * A thought's estimated tokens: a quarter of its characters, rounded, at least 1 once there is any. A rough byte-pair
 * approximation, enough for a figure beside a hidden thought; the figure always says `≈`.
 */
export function estimateTokens(text: string): number {
	if (text.trim().length === 0) return 0;
	return Math.max(1, Math.round(text.length / 4));
}

/**
 * The rate of a thought being written, in tokens per second: its tokens over the seconds since its first observation.
 * `undefined` before the first second has passed, where any rate would be a startup spike.
 */
export function rateOf(tokens: number, elapsedMs: number): number | undefined {
	const seconds = elapsedMs / 1000;
	if (seconds < 1 || tokens <= 0) return undefined;
	return tokens / seconds;
}
