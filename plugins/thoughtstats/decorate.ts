// The decorator: hides thinking text in the transcript's rows and puts stats in its place.
//
// pi.transcript has no component token for a thought, so this decorates the DOM the transcript draws, through the two
// marks it leaves:
//
// - `[data-transcript-thought-row]`: a thought as a row of its own (detail levels 3 and 4). Its text element is found
//   (the longest text of the row, our own pieces excluded), marked, hidden (`display: none`, nothing else of the row
//   changes) and a chip appended to the row: "≈ N tokens" and a Show/Hide toggle.
// - `[data-transcript-thought]`: the thought being written, under a run's line (every detail level). Its text is
//   hidden and a live figure appended: the estimate growing, and once the thought has grown for a few seconds, the
//   rate of that growth ("≈ N tokens · ~R tok/s"). The rate counts only the tokens added since the thought was first
//   observed: a line remounted (or decorated after the person returned to the conversation) already holds text that
//   was written earlier, and dividing all of it by the seconds since that first observation would report the whole
//   thought as written in a moment.
//
// Every decorated element carries its flag (`data-wts-done`, `data-wts-live`), so a row the transcript remounts (a
// detail change) is decorated anew, and the observer's rescan skips what it already did. Only our own elements and
// attributes are added; nothing React manages is removed or reordered, and the hidden text stays in the document, so
// reads of entries and read marks are untouched.

import { estimateTokens, rateOf } from "./stats.ts";

const CSS = `
.wts-chip, .wts-live {
	display: flex;
	align-items: center;
	gap: 0.6em;
	font-size: 12px;
	line-height: 18px;
	opacity: 0.75;
	font-variant-numeric: tabular-nums;
}
.wts-chip { margin-top: 2px; }
.wts-toggle {
	background: none;
	border: none;
	padding: 0 0 0 1em;
	margin: 0;
	font: inherit;
	color: inherit;
	cursor: pointer;
	text-decoration: underline;
	text-underline-offset: 2px;
}
.wts-toggle:hover { opacity: 0.8; }
`;

/** The strings the figures are written with, from the person's language. */
export type Strings = {
	readonly tokens: (n: number) => string;
	readonly rate: (r: number) => string;
	readonly show: string;
	readonly hide: string;
	readonly thinking: string;
};

/**
 * A thought being written's live state: when its first observation was and the token baseline taken then (the rate
 * measures what grows above it), the most text seen, its pieces. `base` stays -1 until the text is first read.
 */
type LiveState = {
	seen: number;
	base: number;
	chars: number;
	readonly label: HTMLElement;
	container: HTMLElement | undefined;
};

export class ThoughtStatsDecorator {
	#strings: Strings | undefined;
	#sheet: CSSStyleSheet | undefined;
	#observer: MutationObserver | undefined;
	#timer: ReturnType<typeof setInterval> | undefined;
	#queued = false;
	#live = new Map<HTMLElement, LiveState>();

	/** Starts watching the document; call once per page, `stop` when the page goes. */
	start(strings: Strings): void {
		this.#strings = strings;
		// The page's CSP (`style-src 'self'`) refuses an inline `<style>` element, so the rules go through CSSOM, as
		// the platform's own editor styles do; an adopted sheet applies document-wide.
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(CSS);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		this.#sheet = sheet;
		this.#scan();
		this.#observer = new MutationObserver(() => this.#schedule());
		this.#observer.observe(document.body, { childList: true, subtree: true });
		this.#timer = setInterval(() => this.#tick(), 500);
	}

	/** Stops watching; the decorated rows stay as they are (their flags and pieces), and a start resumes. */
	stop(): void {
		if (this.#sheet !== undefined) {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== this.#sheet);
			this.#sheet = undefined;
		}
		this.#observer?.disconnect();
		this.#observer = undefined;
		if (this.#timer !== undefined) clearInterval(this.#timer);
		this.#timer = undefined;
		this.#live.clear();
	}

	#schedule(): void {
		if (this.#queued) return;
		this.#queued = true;
		requestAnimationFrame(() => {
			this.#queued = false;
			this.#scan();
		});
	}

	#scan(): void {
		for (const row of document.querySelectorAll("[data-transcript-thought-row]:not([data-wts-done])")) {
			if (row instanceof HTMLElement) this.#decorateRow(row);
		}
		for (const el of document.querySelectorAll("[data-transcript-thought]:not([data-wts-live])")) {
			if (el instanceof HTMLElement) this.#decorateLive(el);
		}
	}

	/**
	 * The element holding the most text of `root`, ours excluded: the thought's text element (or a wrapper of it, which
	 * hides the same). `undefined` for an empty or text-less row.
	 */
	#longestText(root: HTMLElement): HTMLElement | undefined {
		let best: HTMLElement | undefined;
		let bestLength = 0;
		for (const el of root.querySelectorAll<HTMLElement>("*")) {
			if (el.closest(".wts-chip, .wts-live") !== null) continue;
			const length = el.textContent?.length ?? 0;
			if (length > bestLength) {
				best = el;
				bestLength = length;
			}
		}
		return best;
	}

	#decorateRow(row: HTMLElement): void {
		row.dataset.wtsDone = "1";
		const strings = this.#strings;
		if (strings === undefined) return;
		const textEl = this.#longestText(row);
		if (textEl === undefined) return;
		const text = textEl.textContent ?? "";
		if (text.trim().length === 0) return;
		textEl.dataset.wtsText = "";
		textEl.style.display = "none";
		let hidden = true;
		const chip = document.createElement("div");
		chip.className = "wts-chip";
		const label = document.createElement("span");
		label.textContent = strings.tokens(estimateTokens(text));
		const toggle = this.#toggle(strings, () => {
			hidden = !hidden;
			textEl.style.display = hidden ? "none" : "";
			return hidden;
		});
		chip.append(label, toggle);
		row.append(chip);
	}

	#decorateLive(el: HTMLElement): void {
		el.dataset.wtsLive = "1";
		const strings = this.#strings;
		if (strings === undefined) return;
		const container = this.#longestText(el);
		if (container !== undefined) {
			container.dataset.wtsText = "";
			container.style.display = "none";
		}
		const figure = document.createElement("span");
		figure.className = "wts-live";
		const label = document.createElement("span");
		label.textContent = strings.thinking;
		let hidden = true;
		const toggle = this.#toggle(strings, () => {
			hidden = !hidden;
			if (container !== undefined) container.style.display = hidden ? "none" : "";
			return hidden;
		});
		figure.append(label, toggle);
		el.append(figure);
		this.#live.set(el, { seen: Date.now(), base: -1, chars: 0, label, container });
	}

	/** A Show/Hide button whose press hides or shows, saying what the next press does. */
	#toggle(strings: Strings, flip: () => boolean): HTMLElement {
		const button = document.createElement("button");
		button.type = "button";
		button.className = "wts-toggle";
		button.textContent = strings.show;
		button.addEventListener("click", () => {
			button.textContent = flip() ? strings.show : strings.hide;
		});
		return button;
	}

	/** Every half second: the live figures read their thought's most recent text and recompute. */
	#tick(): void {
		const strings = this.#strings;
		if (strings === undefined) return;
		const now = Date.now();
		for (const [el, state] of this.#live) {
			if (!el.isConnected) {
				this.#live.delete(el);
				continue;
			}
			const container: HTMLElement | undefined | null =
				state.container?.isConnected === true ? state.container : el.querySelector("[data-wts-text]");
			if (container === undefined || container === null) continue;
			state.container = container;
			const text = container.textContent ?? "";
			if (state.base < 0) {
				// first reading: whatever is already written happened before now, so it is only the baseline
				state.seen = now;
				state.base = estimateTokens(text);
			}
			if (text.length < state.chars) {
				// a new thought: its count and its baseline start over
				state.seen = now;
				state.base = estimateTokens(text);
			}
			state.chars = Math.max(state.chars, text.length);
			const tokens = estimateTokens(text);
			const grown = tokens - state.base;
			const rate = rateOf(grown, now - state.seen);
			state.label.textContent =
				tokens === 0
					? strings.thinking
					: rate === undefined || grown < 24
						? strings.tokens(tokens)
						: `${strings.tokens(tokens)} · ${strings.rate(rate)}`;
		}
	}
}
