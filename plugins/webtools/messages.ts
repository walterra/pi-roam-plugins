// The texts people see for `walterra.webtools`: its tools kind's title and switches in Settings.

import { webtoolsPlugin } from "./plugin.ts";

export const messages = webtoolsPlugin.messages({
	en: {
		kindTitle: "Web tools",
		toolsNote: "Agents can search the web with Kagi and read public pages as Markdown with Jina Reader.",
		toolsHidden: "Disabled here: agents here and below get no web tools.",
		toolSearch: "Search the web (Kagi)",
		toolFetch: "Fetch a page as Markdown (Jina Reader)",
	},
});
