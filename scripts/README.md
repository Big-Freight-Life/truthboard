# Scripts

Repository checks and automation. Keep security and dependency checks executable in CI. Tests for repository tooling live in `tests/`.

## Review and verify (`scripts/review.sh <PR>`)

Loads its logic from `origin/main`, like `gate.sh` and `merge.sh`. A reviewer agent (read-only `codex exec`) reviews `origin/main...<head>` and returns findings as JSON (`severity`, `file`, `line`, `claim`, `failure_scenario`). A separate verifier agent per critical/important finding tries to refute it. A confirmed finding, a verifier that fails or returns junk, a finding past the verification limit, or a review that cannot complete all set the `gate:blocking` label (fail closed); a clean result clears it. One verdict comment per head sha is created or updated, and only a comment by the same account is ever edited. `merge.sh` refuses while the label is set. Agent output is validated and escaped before it reaches a comment (no mentions, links or HTML). Minor findings are listed, never verified, never blocking.

## Mutation scope

The gate's `mutate` stage (`scripts/gate/mutate.sh`) runs only the sweeps for areas a PR touches: `core`, `authz`, `candidate`, `documents`. `mutate-select.mjs` (loaded from `origin/main`) decides; anything it does not recognise, a change to the sweep tables, the toolchain or the gate itself, or a failure to compute the change list runs the full sweep. Docs, `apps/web` and other non-target changes skip it (the log says so). `npm run mutate` is always the full sweep: run it nightly or before a release (`GATE_MUTATE_ALL=1` forces it inside the gate).

CI uses the same `mutate.sh` and `mutate-select.mjs`, from the checked-out commit. A pull request is compared with its base (the first parent of the merge commit CI checks out); a push to `main` is compared with the commit it replaced (`github.event.before`), and if that commit is missing the diff fails and every sweep runs. A PR that edits `mutate.sh` or `mutate-select.mjs` to narrow its own CI sweep touches `scripts/gate/`, so it needs the merge override below.

## Cloud half: GitHub Actions CI

The cloud half of the gate is the `verify` job of `.github/workflows/ci.yml`. There is no signing key and no status to post: GitHub Actions records a check run on the PR's head, and `merge.sh` reads it. `scripts/gate/ci-check.mjs` counts a check run only if it is named `verify`, is for the PR's exact head sha, was created by the GitHub Actions app (`app.slug == "github-actions"`), and belongs to a check suite that a `.github/workflows/ci.yml` run on that sha owns (a `verify` job in another workflow does not count). Of those, the newest by `started_at` (then id) must be completed with conclusion `success`: a re-run that fails after an earlier success refuses. An API error, a missing run or unreadable output refuses. Keep the job id `verify` and the workflow path stable; renaming either blocks every merge until `ci-check.mjs` is changed to match.

The e2e step runs against a local Convex backend, started and stopped by `scripts/ci/local-convex.sh` the way the local gate's `scripts/gate/e2e.sh` does it: a fresh anonymous local deployment (`CONVEX_AGENT_MODE=anonymous`), no cloud project and no secrets. A stand-in signing key is generated for the run into the gitignored `apps/web/.env.local` (never printed), its public JWKS is set on the deployment, and `scripts/e2e-prepare.mjs` runs when the branch has it. The stop step runs even when e2e fails and deletes the key and the deployment's state, so `e2e:production` runs as before. The backend binary is pinned by `CONVEX_LOCAL_BACKEND_VERSION` in `ci.yml` and cached in `~/.cache/convex` under that version.

The earlier design (a signed cloud agent posting `gate/cloud` through `scripts/cloud.sh`) was never set up and has been removed, with its trusted signing key. A `gate/cloud` status on a commit means nothing now.

## Merge (`scripts/merge.sh <PR>`)

The only merge path; loads its logic from `origin/main`. On the PR's current head it requires: a `gate/mac` or `gate/local` status of success (every entry for that context), CI `verify` success as above, a clean review verdict comment for that head from the merging account, and no `gate:blocking` label. A person then types `merge #<PR> <short sha>` at the controlling terminal (not stdin; no `--yes`, no `--force`). Everything is checked again after the confirmation, and the merge uses `--match-head-commit`.

A PR whose diff against `origin/main` touches `.github/workflows/`, `.github/actions/`, `scripts/ci/` (the scripts CI runs, such as the local Convex start and stop), `scripts/gate/` or the gate entry scripts (`scripts/merge.sh`, `scripts/gate.sh`, `scripts/review.sh`) could weaken the check it is judged by: a pull-request CI run uses the PR's own workflow and scripts. For such a PR, `merge.sh` lists those files and the person must also type `I reviewed the CI and gate changes` before the normal confirmation. A run without a terminal refuses, so an agent cannot supply it.
