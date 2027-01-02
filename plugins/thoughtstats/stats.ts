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
 * The rate of a thought being written, in tokens per second: its tokens over the active seconds observed.
 * `undefined` before the first second has passed, where any rate would be a startup spike.
 */
export function rateOf(tokens: number, elapsedMs: number): number | undefined {
	const seconds = elapsedMs / 1000;
	if (seconds < 1 || tokens <= 0) return undefined;
	return tokens / seconds;
}

const MIN_RATE_MS = 1000;
// Without the transcript's reveal marker, a short pause between streamed pieces is still thinking. A longer one is
// treated as idle; the marker, where available, makes this heuristic unnecessary.
const FALLBACK_IDLE_MS = 1000;

/**
 * The live rate of one thought, with tool-call and other idle time left out. A burst is a continuous period of
 * thinking; the rate is shown only after a second of the current burst, so resuming after a tool call cannot reuse
 * the idle gap as though it were thinking time.
 */
export class RateMeter {
	#base = 0;
	#activeMs = 0;
	#burstMs = 0;
	#lastAt = 0;
	#lastTokens = 0;
	#lastGrowth = 0;
	#active = false;
	#started = false;

	/** Starts a new measurement at the token count already present. */
	reset(tokens: number, now: number): void {
		this.#base = tokens;
		this.#activeMs = 0;
		this.#burstMs = 0;
		this.#lastAt = now;
		this.#lastTokens = tokens;
		this.#lastGrowth = now;
		this.#active = false;
		this.#started = false;
	}

	/**
	 * Adds one observation. `grew` says whether the thought's text grew since the previous observation; `revealing`
	 * is the transcript's reveal state, or undefined where that state is unavailable. Returns undefined while idle,
	 * during the first second of a burst, or before enough tokens have grown.
	 */
	sample(tokens: number, grew: boolean, revealing: boolean | undefined, now: number): number | undefined {
		if (!this.#started || tokens < this.#lastTokens) {
			this.reset(tokens, now);
			this.#started = true;
			this.#active = revealing === true || grew;
			return undefined;
		}
		const elapsed = Math.max(0, now - this.#lastAt);
		const active =
			revealing === true ||
			grew ||
			(revealing === undefined && this.#active && now - this.#lastGrowth <= FALLBACK_IDLE_MS);
		if (grew) this.#lastGrowth = now;
		if (active && this.#active) {
			this.#activeMs += elapsed;
			this.#burstMs += elapsed;
		} else {
			this.#burstMs = 0;
		}
		this.#active = active;
		this.#lastAt = now;
		this.#lastTokens = tokens;
		if (!active || this.#burstMs < MIN_RATE_MS) return undefined;
		return rateOf(tokens - this.#base, this.#activeMs);
	}
}
