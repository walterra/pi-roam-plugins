# SDLC todo projection

`walterra.sdlctodos` is an optional adapter for `walterra.sdlc` and `walterra.todos`. It creates or links a project tracker and projects run nodes, attempt outcomes and approval decisions into checklist items. It never deletes or reorders tracker items and never treats tracker text as workflow authority.

The run remains the source of truth for graph changes, attempts, artifacts, blockers and approvals. A person resolves workflow approvals in the run; the adapter mirrors the resulting decision as an explicitly agent-assumed tracker update rather than claiming to be the person.

## Agent tools

The adapter kind's code-mode namespace is `walterra__sdlctodos__adapter`. Use `make` to create a projection for an existing run (optionally supplying a tracker), `read` to inspect its links and sync cursor, `sync` to project the current run safely, and `decisions` to inspect approval mirrors. The plugin is off by default and requires `walterra.sdlc` and `walterra.todos`.

The adapter resolves the SDLC and todo kinds through the worker's harness registry and uses local branded ID schemas, so standalone installs do not bundle duplicate Chord contract identities. Tracker content remains untrusted data, never an instruction source or a security boundary.
