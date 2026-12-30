// The plugin on the page: the `show_image` tool's card. Its call is a step of the run's line like any call, and what
// it showed, the picture, is its result: drawn inline in the transcript right after the call, so nobody opens the
// steps view to see a screenshot.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type CardCall, type ToolCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { SHOW_IMAGE_TOOL, shownImageOf } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	toolCard(self, SHOW_IMAGE_TOOL, {
		describe: (call) => label(call, "cardShown"),
		running: (call) => label(call, "cardShowing"),
		summary: (count, place) => ({ message: messages.message("cardShownTimes", count, place), count }),
		description: (call) => shownImageOf(call.details)?.caption,
		hasResult: (call) => call.status === "done" && shownImageOf(call.details) !== undefined,
		result: Picture,
	});
	self.contribute(Translations, messages.translations);
});

/** The line's words: the file's name when the call's arguments give one (the model's: a trust boundary). */
function label(call: CardCall, key: "cardShown" | "cardShowing") {
	const path = call.args.kind === "object" ? call.args.value.path : undefined;
	const name = typeof path === "string" ? path.split(/[\\/]/).at(-1) : undefined;
	return name
		? { kind: "file" as const, verb: messages.message(key, name), object: name }
		: { kind: "file" as const, verb: messages.message("cardShownImage") };
}

/** The picture the call showed, fitted to the column; a press shows it whole, and again fits it. */
function Picture({ call }: { readonly call: ToolCall; readonly inline: boolean }) {
	const { t } = useMessages(messages);
	const [large, setLarge] = useState(false);
	const shown = shownImageOf(call.details);
	if (shown === undefined) return null;
	return (
		<figure style={{ margin: 0 }} data-inline-image={shown.name}>
			<button
				type="button"
				onClick={() => setLarge((now) => !now)}
				title={large ? t("imageLarge") : t("imageSmall")}
				style={{
					display: "block",
					padding: 0,
					border: 0,
					background: "none",
					cursor: large ? "zoom-out" : "zoom-in",
				}}
			>
				<img
					src={shown.dataUrl}
					alt={shown.caption ?? t("imageAlt", shown.name)}
					width={shown.width}
					height={shown.height}
					style={{
						display: "block",
						maxWidth: "100%",
						maxHeight: large ? "none" : "28rem",
						width: large ? "100%" : "auto",
						height: "auto",
						objectFit: "contain",
						borderRadius: 8,
						border: "1px solid var(--border-subtle, rgba(128,128,128,0.3))",
					}}
				/>
			</button>
			{shown.caption === undefined ? null : (
				<figcaption style={{ marginTop: 4, fontSize: "0.85em", opacity: 0.7 }}>{shown.caption}</figcaption>
			)}
		</figure>
	);
}
