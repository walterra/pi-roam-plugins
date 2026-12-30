// The plugin's texts people read: the card's words and the picture's description.

import { inlineImagesPlugin } from "./plugin.ts";

export const messages = inlineImagesPlugin.messages({
	en: {
		cardShowing: (name: string) => `Showing ${name}`,
		cardShown: (name: string) => `Showed ${name}`,
		cardShownImage: "Showed an image",
		cardShownTimes: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Showed" : "showed"} ${count === 1 ? "an image" : `${count} images`}`,
		imageAlt: (name: string) => `Image ${name}`,
		imageLarge: "Click to shrink",
		imageSmall: "Click to enlarge",
	},
	de: {
		cardShowing: (name: string) => `Zeige ${name}`,
		cardShown: (name: string) => `${name} gezeigt`,
		cardShownImage: "Bild gezeigt",
		cardShownTimes: (count: number, place: "first" | "later") =>
			`${count === 1 ? (place === "first" ? "Bild" : "ein Bild") : `${count} Bilder`} gezeigt`,
		imageAlt: (name: string) => `Bild ${name}`,
		imageLarge: "Klicken zum Verkleinern",
		imageSmall: "Klicken zum Vergrößern",
	},
});
