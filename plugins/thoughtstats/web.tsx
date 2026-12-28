// Web facet for `walterra.thoughtstats`: the decorator, held for the page's life, drawing nothing.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { type Strings, ThoughtStatsDecorator } from "./decorate.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, Hold);
});

/** The decorator, mounted for the page's life; its rows and figures live in the DOM, not here. */
function Hold() {
	const { t } = useMessages(messages);
	const [decorator] = useState(() => new ThoughtStatsDecorator());
	useEffect(() => {
		const strings: Strings = {
			tokens: (n) => t("tokens", n),
			rate: (r) => t("rate", r),
			show: t("show"),
			hide: t("hide"),
			thinking: t("thinking"),
		};
		decorator.start(strings);
		return () => decorator.stop();
	}, [decorator, t]);
	return null;
}
