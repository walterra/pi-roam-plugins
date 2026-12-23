// Server facet for `walterra.webtools`: the tools kind's switches, a value per thing (`serveToolSwitches`). The tools
// themselves run in the session's worker (`worker.ts`); the Kagi and Jina credentials are added to those requests by
// the machine's gateway (OneCLI), so the plugin holds no secret.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { WEB_SWITCHES, WebToolsKind } from "./contract.ts";
import { webtoolsPlugin } from "./plugin.ts";

const WebSwitches = webtoolsPlugin.thingValue(WebToolsKind, "switches", switchesValue(WEB_SWITCHES));

export default defineFacet((host) => {
	serveToolSwitches(host, WebToolsKind, WEB_SWITCHES, WebSwitches);
});
