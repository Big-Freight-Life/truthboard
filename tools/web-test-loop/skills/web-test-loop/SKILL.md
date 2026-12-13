---
name: web-test-loop
description: The fast test and on-screen verification loop for a Next.js web project — one warm dev server reused by every Playwright run, focused specs and related unit tests while working, one-command light/dark desktop/phone screenshots that double as smoke tests, and the full suite once per batch. Use this whenever you run tests, check a page visually, verify a UI change, review another agent's work, or plan how several agents test one change — even if the user just says "run the tests", "does it pass", "check it in the browser" or "screenshot it".
---

# Web test loop

Starting a fresh dev server for every Playwright run makes it compile every page
again, and running the whole suite after each small edit multiplies that. On a
Next.js app that turns "does this pass" into minutes. This loop keeps one dev
server warm per checkout, runs only what a change touches, and leaves the full
suite to once per batch and CI. A focused spec takes seconds on a warm server.

Scripts live in this plugin at `skills/web-test-loop/scripts/`. Find them once
per session:

```
find ~/.claude/plugins -path '*/web-test-loop/skills/web-test-loop/scripts' -maxdepth 6 2>/dev/null
```

(or the path you passed to `claude --plugin-dir`).

## One-time setup per project

Everything project-specific comes from `.web-test-loop.conf` at the project's
repo root (copy `.web-test-loop.conf.example` from this plugin). Required:

- `WTL_PORT` — the port the warm server listens on. **Use the same port and
  env as the project's `playwright.config` `webServer`**, and make sure that
  config has `reuseExistingServer: !process.env.CI`, so Playwright uses the warm
  server instead of starting its own.
- **The e2e runner gets `WTL_PORT` and `WTL_BASE_URL` in its environment.** The
  project's `playwright.config` must read its port/baseURL from them (e.g.
  `const PORT = Number(process.env.WTL_PORT ?? 3217)`), or a worktree's run will
  silently test another checkout's server on the default port.
- `WTL_SERVE_ENV` — the env the test server needs (e.g. offline test keys,
  blank secrets that switch the app into a local-preview mode).

Put project specifics — which specs guard which areas, pages worth a screenshot
after a UI change — in the project's `CLAUDE.md` or `AGENTS.md`.

## The loop

1. **Warm the server once:** `scripts/loop.sh serve`. Later commands start it
   if needed, so this is optional; it just front-loads the wait.
2. **Run only what you touched:**
   - `scripts/loop.sh e2e e2e/booking.spec.ts` (any Playwright args work, e.g.
     `-g "cancel"`).
   - `scripts/loop.sh unit` — unit tests related to the files changed against
     the base branch (including uncommitted ones), or name files explicitly.
   - `scripts/loop.sh check` — lint and typecheck.
3. **Look at UI changes:** `scripts/shot.sh /book/acme /dashboard` captures
   each path in light and dark at desktop (1280) and phone (390) widths
   (narrow it with `--dark`, `--phone`, `--full` for full page). Read the PNGs
   it prints — **look at them yourself**. It also prints console errors, page
   errors, 5xx responses and horizontal overflow, and exits non-zero if any
   appear, so it is a smoke test as well.
4. Repeat 2–3 while iterating.
5. **Full suite once, at the end of the batch:** `scripts/loop.sh full` —
   check, all unit tests, production build, then all e2e on a freshly
   restarted server. With CI running the suite on every push, this is the
   pre-push confidence run, not a per-edit habit.

### Server state

Many apps keep test data in server memory in local-preview mode. A warm server
therefore carries data from earlier runs (e.g. booked slots). Focused runs
accept that; `loop.sh full` restarts the server first. If a focused run fails
in a way that looks like leftover state, `scripts/loop.sh serve --restart`
and rerun before debugging.

After a code change the dev server hot-reloads; no restart is needed. Restart
after changing env, config files the server reads at startup, or dependencies.

## Don'ts, with the reason

- **Don't start ad-hoc dev servers or write throwaway Playwright scripts** for
  screenshots — that is what `shot.sh` is for, and stray servers hold ports
  other agents need.
- **Don't kill processes you did not start.** If the port is busy with a server
  this checkout did not start, `serve` refuses and prints the process; pick a
  free `WTL_PORT` instead.
- **Don't run the full suite after every edit.** Focused specs while working;
  `full` once per batch; CI gates the merge.
- **Don't commit generated files.** List what the dev server or test runner
  rewrites (e.g. `next-env.d.ts`, `test-results`) in `WTL_CLEAN_PATHS`; the
  loop restores or removes them after each run.
- **Don't trust a screenshot you didn't look at.**

## When several agents work one plan (implementers and reviewers)

Quality first, then speed: focused tests while working, the full suite once on
the combined code before it is pushed.

- **Implementers:** the loop above. Run the specs and unit tests for what you
  changed, `check`, and `shot.sh` every page you changed. **Implementers do not
  run `full`**; the controller does, once, after merging.
- **Text-only or visual-only changes** (copy, colour, spacing): a screenshot
  plus `check` is enough.
- **Reviewers verify with this loop instead of trusting the report**: run the
  specs the diff touches, `shot.sh` every changed page and look at it, and read
  the diff for logic, security and design — tests don't catch those.
- **Parallel tasks run in separate git worktrees**, each with its own port and
  log directory: `WTL_PORT=3227 scripts/loop.sh …` (the log directory follows
  the port by default). Keep worktrees under the project
  (`repo/.claude/worktrees/`), not `/tmp`. Tasks that touch the same files never
  run in parallel.
- **Commit only your own paths** when agents share a tree:
  `git commit -m … -- <paths>`.

### How the controller runs the cycle

1. **Small fixes are done by the controller, not a new agent.** A fresh agent
   spends minutes orienting before it changes anything.
2. **Split a batch by area** across 2–3 agents in separate worktrees; never one
   agent with a mixed list.
3. **Model and rigour follow the risk.** Mechanical and display-only work: a
   mid-tier model, verified by screenshots and existing tests. New features,
   payments, auth and data integrity: the top model and test-first work.
4. **One review per batch.** Critical and important findings go back at once;
   minor ones wait for a single sweep.
5. **Tight briefs.** Name the exact files, functions and line ranges, the
   loop commands to run, and what "done" looks like, so agents don't search.

## Cleaning up after a batch

`scripts/prune.sh` prints a PLAN of warm servers, dead log directories and
stale worktree records; `--yes` applies it (`--keep-current` leaves this
checkout's server running). Run it at the end of every multi-agent batch.

## After the work

Leave the warm server running if the user is about to look at the change, and
tell them the URL; otherwise `scripts/loop.sh stop`.
