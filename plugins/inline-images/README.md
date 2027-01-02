# Inline images

Shows images from tool runs (screenshots, charts, generated pictures) inline in the chat. Without it a picture a tool
made is only in the call's step, a few clicks away in the steps view.

## Trademark notice

Pi is a trademark of Earendil Inc. This project is not affiliated with, endorsed by, or sponsored by Earendil Inc.

See the [Pi Trademark Policy](https://earendil.com/posts/pi-trademark-policy/).

## What it adds

- **`show_image({ path, caption? })`**, a direct tool of every session's agents: reads an image file (PNG, JPEG, GIF,
  WebP, at most 3 MB) on the machine the conversation works on. The model gets one line back, never the picture; its
  card draws the picture inline right after the call; a press opens it full screen in the page's picture viewer (Back closes it, Download saves it).
- **A prompt section** (`<inline-images>`) telling the agents to call it for what the person should see (the screenshot
  that proves a fix, a chart, a render) instead of only naming a path.

The model calls it directly, not from a script: a settled script keeps no details of its calls, so its card couldn't draw
the picture.

## How it works, and its limit

The worker puts the picture into the call's `details` as a data address, which the card draws. That needs only public
plugin API, but the picture is stored in the transcript and travels with its entries: hence the size cap. A
`Files`-download based card would avoid that and is the next step if the cap hurts.
