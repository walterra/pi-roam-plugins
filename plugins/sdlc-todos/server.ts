import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { AdapterKind, AdapterValue, emptyAdapter } from "./model.ts";
import { sdlcTodosPlugin } from "./plugin.ts";

const Value = sdlcTodosPlugin.thingValue(AdapterKind, "state", {
	version: 1,
	schema: AdapterValue,
	empty: emptyAdapter(),
});

export default defineFacet((host) => {
	thingServer(host, AdapterKind, {
		values: [Value],
		implement: ({ thing, self }) => {
			const value = Value.at(self, thing);
			return {
				adapter: () => value.value,
				record: async ({ nodes, attempts, decisions, lastEvent }, ctx) => {
					await value.update((current) => ({ ...current, nodes, attempts, decisions, lastEvent }), ctx);
					return null;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Value.start(thing, { ...input, nodes: [], attempts: [], decisions: [], lastEvent: 0 }, ctx);
		},
	});
});
