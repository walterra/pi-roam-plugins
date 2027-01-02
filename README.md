# pi-roam-plugins

walterra's plugins for [Pi Roam](https://earendil.com/posts/pi-roam/) (`@earendil-works/pi-roam`). Every plugin ships with `"default": "off"`, so adding this repository once lists them under **Settings → This Pi → Plugins** and each is switched on when wanted.

## Trademark notice

Pi is a trademark of Earendil Inc. This project is not affiliated with, endorsed by, or sponsored by Earendil Inc.

See the [Pi Trademark Policy](https://earendil.com/posts/pi-trademark-policy/).

## Install

From the **Plugins** view in Pi Roam (**Add plugin**), enter `git:github.com/walterra/pi-roam-plugins`, or from the CLI:

```sh
pi-roam plugin install git:github.com/walterra/pi-roam-plugins --yes
pi-roam plugin on walterra.webtools
```

## Plugins

| Plugin | ID | Description |
|---|---|---|
| [`webtools`](plugins/webtools/) | `walterra.webtools` | Agent tools for web search (Kagi Search) and fetching pages as Markdown (Jina Reader). |
| [`thoughtstats`](plugins/thoughtstats/) | `walterra.thoughtstats` | Hides the transcript's thinking text and shows stats in its place: ≈ tokens per thought, live tok/s. |
| [`todos`](plugins/todos/) | `walterra.todos` | Todo trackers for sessions: an agent-managed checklist with evidence and decisions (also as Inbox requests), a live board, a session chip and pane, comments that reach the agent, and a cross-project Todos app. |
| [`inline-images`](plugins/inline-images/) | `walterra.inline-images` | Shows images from tool runs inline in the chat: a `show_image` tool with a picture card, and a prompt section that tells agents to use it. |

## Development

```sh
npm install --ignore-scripts
npm run check   # tsc, Biome and `pi-roam plugin check` in every plugin
./scripts/link-pi-roam.sh   # after every install: tests that build a worker facet (todos) need Pi Roam outside node_modules here
npm test
```

Conventions (borrowed from [rcarmo/pi-roam-plugins](https://github.com/rcarmo/pi-roam-plugins)):

- A multi-plugin workspace: `plugins/<slug>` with `"workspaces"` and `"chord": { "plugins": [...] }` in the root `package.json`.
- Plugins ship raw TypeScript; Pi Roam compiles them on the server. Never commit a `dist/`.
- The folder slug is one lowercase word, and `plugin.json`'s `name` is `walterra.<slug>`.
- Every `plugin.json` says `"default": "off"`; its `version` equals `package.json`'s, and `CHANGELOG.md` has a `## [<version>]` heading per release.
- `@earendil-works/pi-roam` is a peer dependency, never in `dependencies`.
