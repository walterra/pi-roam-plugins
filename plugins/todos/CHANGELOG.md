## [Unreleased]

### Changed

- Migrate the tracker board, decision choices, tracker index, session chip and transcript text to ordito islands using `@orditojs/core`, `@orditojs/icons` and `@orditojs/ui-components`, while retaining the Pi Roam held references and action permissions.
- Add the Pi trademark notice to the README and package NOTICE, and use the Pi word mark consistently in the documentation.
- Upgrade to `@orditojs/core` 0.11.5, `@orditojs/ui-components` 0.5.0 and `@orditojs/react-adapter` 0.2.0; use `OrditoView` and Pi Roam's semantic `cssVariables` without remounting open forms on host updates.

## [0.1.0]

### Added

- Initial version: the tracker kind with the rules of pi-todo-tracker (evidence on check, reason on drop, children before parents, decisions that block items), the agents' tools and prompt part.
- The board, with tick, drop, comment, sub-items and your own items; transcript cards for the agent's calls.
- A session header chip and a Todos pane beside the chat; a tracker the agent makes opens there.
- Comments and board answers delivered to the session's agent as your message.
- Decisions raised as Roam requests: a card under the agent's call and a row in the Inbox.
- The Todos app and its Home tile: every tracker below a place, with progress.
