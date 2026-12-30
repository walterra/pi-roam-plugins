// The plugin's names on the page: its side entry's token (the Todos pane of a session, which the header chip opens).

import { plugin } from "@earendil-works/pi-roam/v1/web";

const todosWeb = plugin("walterra.todos");

/** The Todos pane, a side entry of `SessionParts`: the boards of every tracker the session holds. */
export const TrackersPane = todosWeb.sidePart<undefined>("pane");
