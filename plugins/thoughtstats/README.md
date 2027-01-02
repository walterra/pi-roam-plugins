# Thought stats

Hides the transcript's thinking text and shows stats in its place: estimated tokens per thought, and the live thinking rate.

## Trademark notice

Pi is a trademark of Earendil Inc. This project is not affiliated with, endorsed by, or sponsored by Earendil Inc.

See the [Pi Trademark Policy](https://earendil.com/posts/pi-trademark-policy/).

## What it does

The Pi Roam transcript (`pi.transcript`) draws the model's thinking in two places, and has no setting that replaces the text with figures:

- a thought as a row of its own at detail levels 3 and 4,
- the thought being written under a run's line, at every detail level.

This plugin watches the transcript's DOM (through the `data-transcript-thought-row` and `data-transcript-thought` marks the transcript leaves on them) and, wherever it finds either:

- hides the thought's text (nothing is removed from the document — a press of **Show** brings it back),
- puts a small figure in its place: **≈ N tokens** on a committed thought, and **≈ N tokens · ~R tok/s** while one is being written (the rate is the average over time actually spent thinking; tool-call and other idle time are excluded, and the rate is hidden while idle; both figures are estimates, about four characters per token).

It draws nothing of its own beyond those figures, adds no agent tools and keeps no data. The figure is written in the person's language.

## How

The plugin has one facet, its web one: a `pageHold` component that mounts a small DOM decorator for the page's life. The decorator observes the document, decorates each newly drawn thought row or live thought once (flags on the elements say which were done; a remount, e.g. a detail-level change, is decorated anew), and reads the live ones' growth every half second for the rate. The transcript's reveal marker says when text is actually being written; where that marker is unavailable, growth and a short inactivity timeout provide the same pause.

Because it decorates the DOM rather than components, the plugin follows the transcript's markup: if the transcript ever drops those two marks or renames its thought rows, the plugin quietly stops decorating (it never touches anything it doesn't recognise).

## Switch it on

Settings → This Pi → Plugins → **Thought stats** (ships off).
