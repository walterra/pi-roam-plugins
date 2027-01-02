# Todo trackers

Todo trackers for Pi Roam sessions: the agent keeps its checklist in a tracker instead of re-printing it every reply, and people watch and change it beside the chat. A port of [pi-todo-tracker](https://github.com/walterra/agent-tools/tree/main/packages/pi-todo-tracker) (the Pi CLI extension) to the parts of Pi Roam.

## Trademark notice

Pi is a trademark of Earendil Inc. This project is not affiliated with, endorsed by, or sponsored by Earendil Inc.

See the [Pi Trademark Policy](https://earendil.com/posts/pi-trademark-policy/).

## What it adds

- **Tracker** (kind `walterra.todos.tracker`): a checklist with decisions, live. Made by an Editor of a place (a session's agents too). In a session it is that session's; in a project every session below it shares it.
- **The rules** (the same as the CLI extension's, kept in one place on the server so the agent and the board answer to them alike): `check` needs evidence, `drop` needs a reason, a parent closes only after its children, one nesting level, items are never deleted or reordered, and a pending decision blocks the items it names. A person's tick on the board never waits for a decision.
- **Decisions**: the agent asks you to choose between options (`decide-ask`) instead of burying the question in a reply; you answer on the board or in chat. Outcomes the agent assumed stay flagged until you confirm them.
- **The board** (the tracker's view): progress, the decisions waiting for you, the checklist with tick, drop, comment and sub-item, and a box to add your own items. The board, decision choices, tracker index, session chip and transcript text are ordito islands; the Pi Roam React facets supply held references, permissions, actions and navigation.
- **In every session**: a chip in the session's header (`3/7 · 1 decision`, the nearest tracker) opens the **Todos** pane beside the chat, with the board of each tracker the session holds. A tracker the agent makes opens there by itself.
- **Comments and answers reach the agent**: a comment on an item, or an answer given on the board, is placed in the session as your message and wakes an idle agent. Ticks, drops and new items need no message: the agent reads them in its digest at its next request.
- **Decisions as requests**: `decide-ask` also raises a Roam request, so the question shows as a card under the agent's call and in the Inbox (also on a phone). Answering it records the decision in the tracker as yours and wakes the agent.
- **The Todos app** (Home tile, or under a place): every tracker of a place and of everything below it, with progress and the decisions waiting, filtered by name.

## For agents

While a tracker is in the session (or in a project above it) the agent gets, directly: `walterra__todos__tracker__` + `list`, `add`, `split`, `check`, `drop`, `reopen`, `note`, `decide-ask`, `decide-resolve`, `decide-supersede`, `decide-withdraw`. Each acts on the nearest tracker unless it is given `tracker`. A session with no tracker gets none of them, and no prompt text. `make` (behind code mode, `walterra__todos__tracker__make`) creates one in the session, or in a place.

The prompt carries the rules (constant text) and a digest of each tracker: its open items, pending decisions and unconfirmed outcomes. It is rendered from live state and Durable sends only what changed.

## For people

**+ New** in a session or a project makes a tracker; open it from the place's list. Comments and answers wake the agent; ticks, drops and new items reach it through the digest at its next request.

## Development

```sh
npm install --ignore-scripts
./scripts/link-pi-roam.sh   # from the repository root, after every install: tests that build a worker need it
npm run check               # needs Node 26 (the Pi runtime: ~/Library/Application Support/Pi/runtime/*/node/bin)
npm test
npm run test:page           # needs Chrome or Chromium: CHROMIUM_BIN
```

`rules.ts` is the port of pi-todo-tracker's `store.ts` and `decisions.ts`; `test/rules.test.ts` is its test suite.

The UI uses `@orditojs/core`, `@orditojs/icons`, `@orditojs/react-adapter` and `@orditojs/ui-components`. Keep one shared `@orditojs/core` instance: duplicate copies can silently break ordito subscriptions and rendering. Pi Roam host packages, including React and React DOM, remain host peer/dev dependencies, not runtime dependencies of the ordito views. `ordito-island.tsx` delegates mounting and cleanup to the first-party `OrditoView` adapter and maps Pi Roam's semantic tokens through `cssVariables`; the stylesheet is loaded through the host bundle rather than injected as inline CSS. The server and rules remain independent of the DOM.
