# Changelog

## [Unreleased]

- Record agent-raised approval request receipts and require the person's answer before run-page resolution.
- Upgrade the Ordito workflow visualization to `@orditojs/graph@0.1.1` and `@orditojs/core@0.11.5`, adding interactive selection, pan/zoom, keyboard navigation, large-graph windowing, and node details while preserving durable state and approvals.
- Make the SDLC workflow graph responsive to its available panel width and height without fixed-canvas overflow.
- Use a vertical single-column workflow graph on phone viewports while preserving the horizontal desktop layout.
- Fix narrow desktop sidebar layout with container-based responsive layout and restore touch dragging and pinch zoom in vertical phone graphs.
- Add fully working GitHub issue intake and isolated, person-approved branch/PR automation with durable operation binding, local mock parity, repository allowlisting and credential redaction.
- Add the `walterra.sdlc.workflows` app page for searching accessible workspace runs and opening their existing graph and approval views, plus a Home tile that opens the overview.

## [0.1.0]

- Initial durable adaptive workflow engine and agent tools.
