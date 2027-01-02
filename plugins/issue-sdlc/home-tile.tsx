// The SDLC Workflows tile on Pi Roam's Home page. Home draws these parts after Coding; the app itself remains
// workspace-scoped, and at home its selection includes every run below Pi that the reader may open.

import { homePath, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { messages } from "./messages.ts";
import { WorkflowsApp } from "./plugin.ts";

const WORKFLOWS: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 0, "coral"],
		[0, 4, "coral"],
		[2, 2, "yellow"],
		[4, 0, "blue"],
		[4, 4, "blue"],
		[2, 0, "cyan"],
		[2, 4, "cyan"],
	],
};

/** Tells Home the Workflows tile before the page paints and draws nothing itself. */
export function WorkflowsTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const title = t("workflowsApp");
	useLayoutEffect(() => {
		onTile({ title, glyph: WORKFLOWS, path: homePath([], WorkflowsApp) });
	}, [onTile, title]);
	return null;
}
