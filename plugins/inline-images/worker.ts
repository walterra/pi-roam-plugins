// The plugin on a session's worker: one always-installed extension giving every conversation the `show_image` tool and
// the prompt section that tells the agent when to use it.
//
// `show_image` reads an image file on the machine the conversation works on and reports it, as a data address in its
// details, for its card (`web.tsx`) to draw in the transcript. The model gets one line back, never the picture: it
// has `read` for looking at an image itself. The tool is the model's alone (`callers`): a settled script keeps no
// details of its nested calls, so a card could not draw their pictures.

import { defineFacet, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { SHOW_IMAGE_MAX_BYTES, SHOW_IMAGE_TOOL, type ShownImageDetails } from "./contract.ts";
import { dimensionsOf, mimeTypeOf } from "./image-bytes.ts";
import { inlineImagesPlugin } from "./plugin.ts";

/** What the agent is told: when to show an image and how (a prompt is plain English, never a message). */
export const SHOW_IMAGE_PROMPT =
	`When a task produces an image the person should see — a screenshot of a page or app you are testing, a chart, a ` +
	`render, a generated picture — save it to a file and call \`${SHOW_IMAGE_TOOL}\` with its path, so it appears ` +
	`inline in the chat. The person otherwise has to open the tool call to find it, so never just name the path. ` +
	`Call it directly, not from a script, once per image the person should look at, after the step that made it ` +
	`(e.g. the screenshot that proves a fix, not every intermediate one), with a short \`caption\` saying what it ` +
	`shows. It shows the picture to the person only; you do not see it (use \`read\` on an image to look at it ` +
	`yourself). PNG, JPEG, GIF and WebP up to ${SHOW_IMAGE_MAX_BYTES / (1024 * 1024)} MB; for a larger one, ` +
	`save a smaller or JPEG copy first.`;

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: inlineImagesPlugin.id("agent"),
			tools: [showImageTool()],
			sections: [
				section("inline-images", ({ agent }) =>
					agent.tools.some(({ name }) => name === SHOW_IMAGE_TOOL) ? SHOW_IMAGE_PROMPT : undefined,
				),
			],
		}),
	]);
});

/** `show_image`: an image file reported for the transcript. */
function showImageTool() {
	return defineTool({
		name: SHOW_IMAGE_TOOL,
		direct: true,
		callers: ["model"],
		description:
			"Shows an image file inline in the chat for the person: a screenshot, a chart, a render. Pass the file's " +
			"path (absolute, or relative to where you work) and optionally a short caption. PNG, JPEG, GIF or WebP, at " +
			`most ${SHOW_IMAGE_MAX_BYTES / (1024 * 1024)} MB. The person sees it; you don't (use \`read\` to look yourself). ` +
			"Call it directly, not from a script.",
		parameters: obj({ path: str({ min: 1, max: 4096 }), caption: opt(str({ max: 300 })) }),
		replay: "safe",
		execute: async ({ path, caption }, api, context) => {
			const env = api.env;
			if (env === undefined)
				throw new Error("No machine to read the image from: this conversation has no environment.");
			const placed = await env.absolutePath(path, context);
			if (!placed.ok) throw new Error(`Cannot place ${path}: ${placed.error.message}`);
			const opened = await env.openBinaryReader(placed.value, undefined, context);
			if (!opened.ok) throw new Error(`Cannot open ${path}: ${opened.error.message}`);
			const reader = opened.value;
			try {
				const info = await reader.info(context);
				if (!info.ok) throw new Error(`Cannot read ${path}: ${info.error.message}`);
				const { size } = info.value;
				if (size > SHOW_IMAGE_MAX_BYTES)
					throw new Error(
						`${path} is ${(size / (1024 * 1024)).toFixed(1)} MB; the most shown is ${SHOW_IMAGE_MAX_BYTES / (1024 * 1024)} MB. ` +
							"Save a smaller or JPEG copy and show that.",
					);
				const bytes = await reader.read(0, size, context);
				if (!bytes.ok) throw new Error(`Cannot read ${path}: ${bytes.error.message}`);
				const mimeType = mimeTypeOf(bytes.value);
				if (mimeType === undefined) throw new Error(`${path} is not a PNG, JPEG, GIF or WebP image.`);
				const name = path.split(/[\\/]/).at(-1) || path;
				const dims = dimensionsOf(bytes.value, mimeType);
				const details: ShownImageDetails = {
					path: placed.value,
					name,
					mimeType,
					size,
					...(dims ?? {}),
					...(caption === undefined || caption === "" ? {} : { caption }),
					dataUrl: `data:${mimeType};base64,${Buffer.from(bytes.value).toString("base64")}`,
				};
				const shape = dims === undefined ? "" : `${dims.width}x${dims.height}, `;
				return {
					output: [
						{
							type: "text",
							text: `Showed ${name} (${shape}${Math.ceil(size / 1024)} KB) to the person in the chat.`,
						},
					],
					details,
				};
			} finally {
				await reader.close(context);
			}
		},
	});
}
