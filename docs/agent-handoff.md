# Truthboard: start here (Claude agent picking up a slice)

The builders and reviewers are Claude agents (owner, 2026-12-13). This page is the short entry point. The full rules are in `docs/codex-handoff.md` and the ordered work is in `docs/codex-build-plan.md` (the file names are kept so existing links work).

## 1. Read, in this order

1. `AGENTS.md`: the repository map, commands and boundaries.
2. `docs/codex-handoff.md`: principles, who owns what, rules, testing, git.
3. `docs/codex-build-plan.md`: your slice's row (owner, dependencies, data, scope, **Done when**), the "Safety checks (every slice)" list, "Stack and infrastructure", and the coverage table.
4. The spec sections your slice cites: `docs/superpowers/specs/2026-11-05-truthboard-design.md` (rev 9 summary at the top; rev 9 decisions in section 14).
5. `prototype/README.md`, then the prototype files your slice's **Ports:** line names. The prototype is the design reference: port the screens and rules, never its state, router, `innerHTML` rendering or fixtures.
6. The prototype's `test.mjs` rules for your area: port them as unit or Convex tests.
7. `docs/codex-s2-s3-handoff.md` if your slice needs a user, a role or protected data.
8. `docs/design-system.md` for any UI.

## 2. Pick a slice

- Take the first slice in the build plan whose **Depends** are all merged on `main` and that nobody else is working on.
- If its owner is **security-critical**, only take it when you have been assigned it; a separate Claude agent reviews it and Ray signs it off.
- If it is gated on **Ray** (a key, an account, a decision) or **Counsel**, skip it and take the next unblocked one. Never start S6.
- Never stub around a blocker silently. Say what blocked you in your report.
- If a prototype file you need isn't in the coverage table, stop and ask.

## 3. Test commands (from `AGENTS.md`)

- `npm run typecheck`
- `npm test`
- `npm run mutate` (when core or the authorization adapter changed)
- `npm run build`
- `npm run e2e`
- `bash scripts/check-deps.sh`
- `zsh tools/web-test-loop/loop.sh unit|e2e|check|build|full`
- `zsh tools/web-test-loop/shot.sh <path>`, and look at the screenshots yourself: employer and operator pages at 1280, candidate and public pages at 1280 and 390, light and dark.

Write the failing test first. Run only what you touched while working; run the full suite once per batch.

## 4. Safety rules (hard)

- **Never handle live keys.** No Clerk, Convex Cloud, Vercel, Jev, Gemini or email-provider key in code, tests, prompts or logs. Build against the local Convex deployment and the stand-in identity provider (`convex/identity/authProviders.ts`). The owner adds live keys in the final phase (F1). That includes `INVITE_OPEN_SECRET` (I1's invite open counter), set to the same random value in both Vercel and Convex before the pilot (without it, invite opens stay at 0); local e2e uses a fixed test-only value from `scripts/e2e-prepare.mjs`.
- **All outbound requests go through `packages/egress`.** Only `packages/judgment` talks to a judgment provider.
- **No deploys.** No `convex deploy`, `vercel`, cloud resources, pushes to `main`, or enabling OAuth.
- **Guards:** `.claude/hooks/block-main-push.sh` blocks pushes to `main`, `--no-verify`, `core.hooksPath` changes and PR merges; `.githooks/pre-push` refuses any push to `main`. Don't work around them; if one blocks you, you're on the wrong branch.
- **The merge goes through `scripts/merge.sh <PR>` with a person at the terminal.** No agent merges. Before that, a separate Claude agent (reviewer) reviews the PR and the gate (`scripts/gate.sh`, `scripts/review.sh`) has no blocking findings.
- Authorization reads generic identity claims and never references Clerk. Only the assigned security-critical builder edits `convex/authz` or the identity adapter.
- Every slice meets the build plan's safety checks: masking, no ranking, the audit pause and ratings switch, no key fields, egress only, internal stays internal. Test payloads, not screens.

## 5. Report

After each slice, report back to the agent or person who assigned it:

- the branch, the commit hashes and the PR number;
- what changed, one line per area;
- the commands you ran and their results (say so if one failed, with the output);
- review status (reviewer agent and gate);
- anything you stopped on, skipped, or left as an open question, and the next unblocked slice.
