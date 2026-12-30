// What the tool reads off an image's bytes without decoding it: its type and, where the header says, its size.

/** The type of the image `bytes` hold, by its magic number; none for anything else. */
export function mimeTypeOf(bytes: Uint8Array): string | undefined {
	const at = (index: number, ...values: number[]) => values.every((value, offset) => bytes[index + offset] === value);
	if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
	if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
	if (at(0, 0x47, 0x49, 0x46, 0x38)) return "image/gif";
	if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
	return undefined;
}

/** A PNG's or GIF's size from its header, so the card can hold the picture's room; none for the other types. */
export function dimensionsOf(bytes: Uint8Array, mimeType: string): { width: number; height: number } | undefined {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	if (mimeType === "image/png" && bytes.length >= 24) return { width: view.getUint32(16), height: view.getUint32(20) };
	if (mimeType === "image/gif" && bytes.length >= 10)
		return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
	return undefined;
}
