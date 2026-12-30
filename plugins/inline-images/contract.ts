// What the worker and the page share: the tool's name and the details a `show_image` call carries, which its card
// draws. Data only: both facets import it.
import type { JsonValue } from "@earendil-works/pi-roam/v1";

/** The tool's name: direct, so the model calls it like `read` (a script's nested call keeps no details). */
export const SHOW_IMAGE_TOOL = "show_image";

/** The most bytes of an image the tool shows: the picture travels in the call's details, so it stays small. */
export const SHOW_IMAGE_MAX_BYTES = 3 * 1024 * 1024;

/** What a finished call reports for its card: the picture, as a data address, and what is known of it. */
export type ShownImageDetails = {
	readonly path: string;
	readonly name: string;
	readonly mimeType: string;
	readonly size: number;
	readonly width?: number;
	readonly height?: number;
	readonly caption?: string;
	readonly dataUrl: string;
};

/** `value` as the details of a call (`details` is the model's and the worker's: a trust boundary), else `undefined`. */
export function shownImageOf(value: JsonValue | undefined): ShownImageDetails | undefined {
	if (value === null || typeof value !== "object" || Array.isArray(value)) return undefined;
	const { path, name, mimeType, size, width, height, caption, dataUrl } = value;
	if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return undefined;
	if (typeof path !== "string" || typeof name !== "string" || typeof mimeType !== "string") return undefined;
	if (typeof size !== "number") return undefined;
	return {
		path,
		name,
		mimeType,
		size,
		...(typeof width === "number" ? { width } : {}),
		...(typeof height === "number" ? { height } : {}),
		...(typeof caption === "string" ? { caption } : {}),
		dataUrl,
	};
}
