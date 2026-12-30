// The plugin on the page: the `show_image` tool's card. Its call is a step of the run's line like any call, and what
// it showed, the picture, is its result: drawn inline in the transcript right after the call, so nobody opens the
// steps view to see a screenshot.

import { ImageViewer, type ImageViewerItem } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type CardCall, type ToolCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo, useState } from "react";
import { SHOW_IMAGE_TOOL, shownImageOf } from "./contract.ts";
import { messages } from "./messages.ts";

/** The sheet a picture is open as, followed by its call's id. */
const SHEET = "walterra.inline-images.picture";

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

/**
 * The picture the call showed, fitted to the column; a press opens it full screen in Elanor's viewer, a sheet of the
 * page that Back closes (as the transcript's own pictures). Each picture's sheet is named by its call: one name for
 * all would open every viewer of the transcript at once.
 */
function Picture({ call }: { readonly call: ToolCall; readonly inline: boolean }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [handle] = useState(() => ImageViewer.createHandle<ImageViewerItem>());
	const shown = shownImageOf(call.details);
	// The size the header gave, else what the browser decodes (a JPEG's or WebP's): the viewer needs both.
	const [decoded, setDecoded] = useState<{ width: number; height: number } | undefined>(undefined);
	const width = shown?.width ?? decoded?.width;
	const height = shown?.height ?? decoded?.height;
	const dataUrl = shown?.dataUrl;
	const name = shown?.name;
	const alt = shown?.caption ?? (name === undefined ? "" : t("imageAlt", name));
	const pictures = useMemo(
		() =>
			dataUrl === undefined || width === undefined || height === undefined
				? []
				: [{ src: dataUrl, width, height, alt, filename: name }],
		[dataUrl, width, height, alt, name],
	);
	if (shown === undefined) return null;
	const sheetName = `${SHEET}:${call.toolCall}`;
	const { close } = sheet;
	return (
		<figure style={{ margin: 0 }} data-inline-image={shown.name}>
			<ImageViewer.Trigger
				aria-label={t("imageShow", shown.name)}
				handle={handle}
				index={0}
				pictures={pictures}
				disabled={pictures.length === 0}
				style={{ display: "block", padding: 0, border: 0, background: "none", cursor: "zoom-in" }}
			>
				<img
					src={shown.dataUrl}
					alt={alt}
					width={shown.width}
					height={shown.height}
					onLoad={(event) =>
						setDecoded({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
					}
					style={{
						display: "block",
						maxWidth: "100%",
						maxHeight: "28rem",
						width: "auto",
						height: "auto",
						objectFit: "contain",
						borderRadius: 8,
						border: "1px solid var(--border-subtle, rgba(128,128,128,0.3))",
					}}
				/>
			</ImageViewer.Trigger>
			{shown.caption === undefined ? null : (
				<figcaption style={{ marginTop: 4, fontSize: "0.85em", opacity: 0.7 }}>{shown.caption}</figcaption>
			)}
			<ImageViewer.Root
				handle={handle}
				open={sheet.isOpen(sheetName)}
				onOpenChange={(next) => (next ? sheet.open(sheetName) : close())}
			>
				<ImageViewer.Popup label={() => shown.caption ?? shown.name}>
					<ImageViewer.Picture />
					<ImageViewer.Actions aria-label={t("pictureActions")}>
						<ImageViewer.Download aria-label={t("pictureDownload")} />
					</ImageViewer.Actions>
					<ImageViewer.Close aria-label={t("pictureClose")} />
				</ImageViewer.Popup>
			</ImageViewer.Root>
		</figure>
	);
}
