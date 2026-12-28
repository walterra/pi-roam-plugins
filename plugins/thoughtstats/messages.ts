// The texts people see for `walterra.thoughtstats`: the stats' words in the transcript.

import { thoughtStatsPlugin } from "./plugin.ts";

export const messages = thoughtStatsPlugin.messages({
	en: {
		/** A thought's estimated token count. */
		tokens: (n: number): string => `≈ ${n.toLocaleString("en-US")} tokens`,
		/** The measured rate of a thought being written. */
		rate: (r: number): string => `~${Math.round(r).toLocaleString("en-US")} tok/s`,
		/** The toggle's words: what a press does next. */
		show: "Show",
		hide: "Hide",
		/** What a thought being written says before its first words. */
		thinking: "Thinking…",
	},
});
