// Pi Roam's thing view is the host for the ordito tracker board. The board itself lives in tracker-board.tsx; this
// file keeps the facet's held-reference and action integration, including the session used for comments and answers.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { sessionOf } from "@earendil-works/pi-roam/v1";
import { type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { TrackerKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { OrditoIsland, type Translate, useOrditoAction } from "./ordito-island.tsx";
import type { Styles } from "./ordito-ui.tsx";
import { type BoardProps, type TRACKER_READ, type TrackerHeld, trackerBoardView } from "./tracker-board.tsx";
import styles from "./tracker-view.module.css";

export { TRACKER_READ } from "./tracker-board.tsx";

type Props = ThingViewProps<typeof TrackerKind, typeof TRACKER_READ>;

/** The tracker's view where a thing opens: asked from the place it is opened through, which is the session beside a chat. */
export function TrackerScreen({ held, workspace }: Props) {
	return <TrackerBoard held={held} session={sessionOf(workspace)} />;
}

/** The board over a held tracker, hosted as one ordito island. */
export function TrackerBoard({
	held,
	session,
	title,
}: {
	readonly held: TrackerHeld;
	readonly session: SessionId;
	readonly title?: string | undefined;
}) {
	const action = useAction(held);
	const { t } = useMessages(messages);
	// Pending and error have their own ordito signals, so action state changes do not recreate the bridge or remount the board.
	const bridge = useOrditoAction(action);
	const props: BoardProps = {
		held,
		write: held.can.write,
		session,
		title,
		action: bridge,
		t: t as unknown as Translate,
		styles: styles as Styles,
	};
	return <OrditoIsland props={props} view={trackerBoardView} />;
}
