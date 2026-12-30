// The pure parts: the type and size read off bytes, and the card's check of a call's details.

import assert from "node:assert/strict";
import { it } from "node:test";
import { shownImageOf } from "../contract.ts";
import { dimensionsOf, mimeTypeOf } from "../image-bytes.ts";

/** A PNG header of `width` x `height`: the signature, then an IHDR's start. */
function png(width: number, height: number): Uint8Array {
	const bytes = new Uint8Array(33);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	const view = new DataView(bytes.buffer);
	view.setUint32(16, width);
	view.setUint32(20, height);
	return bytes;
}

it("knows the image types by their first bytes, and nothing else", () => {
	assert.equal(mimeTypeOf(png(1, 1)), "image/png");
	assert.equal(mimeTypeOf(Uint8Array.of(0xff, 0xd8, 0xff, 0xe0)), "image/jpeg");
	assert.equal(mimeTypeOf(Uint8Array.from(Buffer.from("GIF89a"))), "image/gif");
	assert.equal(mimeTypeOf(Uint8Array.from(Buffer.from("RIFF\0\0\0\0WEBPVP8 "))), "image/webp");
	assert.equal(mimeTypeOf(Uint8Array.from(Buffer.from("<svg></svg>"))), undefined);
	assert.equal(mimeTypeOf(new Uint8Array()), undefined);
});

it("reads a PNG's and a GIF's size from its header", () => {
	assert.deepEqual(dimensionsOf(png(640, 360), "image/png"), { width: 640, height: 360 });
	assert.equal(dimensionsOf(Uint8Array.of(0xff, 0xd8, 0xff), "image/jpeg"), undefined);
	assert.equal(dimensionsOf(Uint8Array.of(0x89, 0x50), "image/png"), undefined);
});

it("takes only well-formed details for a picture", () => {
	const good = {
		path: "/a/b.png",
		name: "b.png",
		mimeType: "image/png",
		size: 3,
		dataUrl: "data:image/png;base64,AAAA",
	};
	assert.deepEqual(shownImageOf(good), good);
	assert.equal(shownImageOf({ ...good, dataUrl: "https://example.com/x.png" }), undefined);
	assert.equal(shownImageOf({ ...good, size: "3" }), undefined);
	assert.equal(shownImageOf(null), undefined);
	assert.equal(shownImageOf([]), undefined);
	assert.equal(shownImageOf(undefined), undefined);
});
