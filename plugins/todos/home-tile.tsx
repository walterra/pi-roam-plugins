// The Todos app's tile on Home: its title, a checklist on the brand's pixel grid, and the address it opens.

import { homePath, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { TodosApp } from "./contract.ts";
import { messages } from "./messages.ts";

/** Three ticked lines: a box and a bar each, row and column counted from 0. */
const CHECKLIST: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 0, "coral"],
		[0, 2, "blue"],
		[0, 3, "blue"],
		[0, 4, "blue"],
		[2, 0, "yellow"],
		[2, 2, "blue"],
		[2, 3, "blue"],
		[4, 0, "cyan"],
		[4, 2, "blue"],
		[4, 3, "blue"],
		[4, 4, "blue"],
	],
};

/** Tells Home the tile before the page paints, and draws nothing itself. */
export function TodosTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const title = t("home");
	useLayoutEffect(() => {
		onTile({ title, glyph: CHECKLIST, path: homePath([], TodosApp) });
	}, [onTile, title]);
	return null;
}
