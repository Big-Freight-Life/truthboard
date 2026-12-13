# Changelog

## 1.0.2 — 2026-10-13

- `loop.sh e2e` exports `WTL_PORT` and `WTL_BASE_URL` to the test runner. Projects
  must read them in `playwright.config`; otherwise a worktree on another port
  silently tests the default port's server.

## 1.0.1 — 2026-10-13

- Configured commands run through `zsh -c`, so `&&`, pipes and quotes work
  (e.g. `WTL_TYPECHECK_CMD="npx next typegen >/dev/null && npm run -s typecheck"`).

## 1.0.0 — 2026-10-13

- `loop.sh`: one warm dev server per checkout and port (own process group, ready
  check, reuse, restart, stop), focused Playwright specs, related unit tests,
  check, build, and `full` on a freshly restarted server.
- `shot.sh`: light/dark × desktop/phone screenshots with console, page-error,
  5xx and horizontal-overflow checks.
- `prune.sh`: plan-then-apply cleanup of servers, logs and worktree records.
- Skill with the implementer / reviewer / controller workflow.
