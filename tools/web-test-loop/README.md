# Vendored web-test-loop

This is the pinned upstream `Big-Freight-Life/web-test-loop` checkout recorded in `VERSION`.
Project-specific entry points are provided at this folder's root so the handoff commands stay stable:

- `loop.sh` — warm server, focused tests, check, build and full loop.
- `shot.sh` — screenshots and browser smoke checks.
- `prune.sh` — stale server and worktree cleanup.

Configuration is committed at the repository root in `.web-test-loop.conf`.
