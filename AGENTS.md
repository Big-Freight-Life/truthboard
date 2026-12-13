# Repository map and working rules

## Layout

- `apps/web/`: Next.js App Router frontend only.
- `convex/`: backend only (schema, queries, mutations, actions). Security-owned (separate reviewer agent plus human sign-off): `convex/authz` and the Clerk/Convex connection. Builder agents add domain folders (`convex/<domain>/`) only after the authz contract lands; `convex/_generated` is generated, never hand-edited.
- `packages/core/`: framework-free product rules and unit tests.
- `packages/egress/`: the sole outbound-request package (S4).
- `packages/judgment/`: the Jev client, questions, state builders and fake client (A0).
- `packages/documents/`: framework-free document parser interface and pure text parser.
- `prototype/`: approved visual reference only; never import its state, router, fixtures or `innerHTML` rendering.
- `tools/web-test-loop/`: pinned test, screenshot and warm-server scripts.
- `scripts/`: repository checks; `docs/`: specs, plan and handoff; `.github/`: key-free CI.

Convex lives at the repo root in `convex/` (decided in S2). Convex setup, `convex dev`/`deploy`, keys and the authz layer are Claude-owned; do not move Convex code.

## Commands

- `npm run typecheck`
- `npm test`
- `npm run mutate`
- `npm run build`
- `npm run e2e`
- `bash scripts/check-deps.sh`
- `zsh tools/web-test-loop/loop.sh unit|e2e|check|build|full`
- `zsh tools/web-test-loop/shot.sh <path>`

## Boundaries

Builders are Claude agents. Start at `docs/agent-handoff.md`, then follow `docs/codex-handoff.md` and `docs/codex-build-plan.md` (file names kept for links; they now cover Claude agents). Frontend code has no business decisions, protected data access or direct outbound requests. All state and server data must follow the package and backend ownership boundaries. Never handle Clerk, Convex or Jev live keys. Do not deploy, push, enable OAuth, or start S6. Never push to `main` or merge a pull request: a Claude Code hook (`.claude/hooks/block-main-push.sh`) and a git pre-push guard (`.githooks/pre-push`, enabled in cloud environments) block it, and a person merges with `scripts/merge.sh`.
