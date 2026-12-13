# Truthboard Plan 2: App Skeleton and Data Layer — Design (for approval)

Status: **draft for Ray's approval.** No code is written until this is approved, and then only through
a plan that follows `superpowers:writing-plans`. Parent spec: `2026-11-05-truthboard-design.md` (rev 7).
Plan 1 (the pure-TypeScript core in `packages/core`) is complete and tagged `plan-1-core-complete`.

## 1. Goal

Turn the tested core library into a running, locked-down application shell: sign-in, roles, one
authorization layer, one egress service, an operator console, and the storage mechanics that deletion
and retention depend on. No candidate or recruiter features yet (those are Plans 3 and 4). When Plan 2
is done, nothing can read protected data except through the authorization layer, and that is proven by
tests, not by convention.

## 2. What is blocked and what is not

Counsel's answers gate only part of this plan. The plan is therefore split so work can start now.

| Part | Contents | Gate |
|---|---|---|
| **2A** | Workspace and Next.js skeleton, CI, Clerk sign-in and roles, authorization layer, access/audit log, egress service, operator console and company review | None. Needs only Ray's accounts (section 9) |
| **2B** | Jurisdiction and eligibility data, retention archive, deletion ledger, tombstones, deletion generations, restore replay, **schema freeze** | Counsel answers to packet questions 1, 2, 5, 7 and the video-spike decision (Task A2) |

2A uses only tables marked **provisional** (section 5). Nothing in 2A may be built in a way that makes
2B's answers expensive to apply. If counsel's answers change a provisional table, that is an expected
edit, not a rewrite.

## 3. Architecture

- **Repo layout (npm workspaces, existing):** `packages/core` (done), `apps/web` (Next.js App Router),
  `packages/egress` (new, server-only). Convex functions live in `apps/web/convex`.
- **Stack versions:** latest stable of Next.js, Convex, Clerk and TypeScript, **verified against the
  registry at scaffold time, pinned exactly**, Node 24.22.1 and npm 11.19.1 as already pinned. Before any
  Next.js code, read the installed docs in `node_modules/next/dist/docs/` (the Beamboard AGENTS.md warns
  this version line has breaking changes). Beamboard is a read-only reference: copy the Clerk/Convex
  auth wiring selectively, touch nothing there.
- **Core stays pure.** The app imports `@truthboard/core`; core never imports the app. Every rule that
  already exists in core (eligibility, authz, versions, evaluation validity) is called, not re-implemented.
- **Trusted adapters.** Core cannot prove who called it, so Plan 2 builds the adapter that supplies that
  proof, satisfying the plan's recorded boundaries (a) to (d): the approval channel comes from the
  authenticated session type; grants, quotas, approvals and prerequisite evidence are loaded from storage,
  never from request input; the `EligibilityDecision` is computed fresh per protected operation; prerequisite
  evidence carries monotonic revision numbers. Boundaries (e) and (f) belong to Plans 3 to 5.
- **No deployment in Plan 2.** Local dev and CI only. No production or preview deploy until the final
  security gate (spec 11.6).

## 4. Components

### 4.1 Skeleton and CI (2A, slice S1)
Next.js app with strict TypeScript, a health route, security headers, and no feature code. CI runs
typecheck, tests, build, the existing mutation sweep, the dependency check, and the import-boundary test
(4.3). Dependabot and the dependency check already exist for the repo.

### 4.2 Identity and roles (2A, slice S2)
- Clerk sign-in: LinkedIn OIDC for candidates; work email or Google for recruiters.
- Roles are `candidate`, `recruiter`, `operator`. **Roles live in Convex and are read server-side**; a role
  claim from the browser is never trusted. Operators are added only by direct, audited database action
  (no self-service path).
- **Session type** (`candidate-web`, `recruiter-web`, `operator-web`, later `mcp`) is derived from the
  authenticated session and is what supplies `ApprovalConfirmation.channel`.
- Sign-in for a user with no role yields a role-choice step. A candidate can never become a recruiter or
  operator by clicking.

### 4.3 Authorization layer and the import boundary (2A, slice S3)
- One module, `convex/authz`, is the only code allowed to read protected tables. Feature code calls typed
  functions such as `readCandidateForJob(ctx, ...)`, which re-check membership, company, job, visibility,
  blocks and the compliance decision on every call (spec 6.6).
- **Deny by default.** A new table is unreadable until a rule is written for it.
- **Import-boundary test:** a CI test fails if any file outside `convex/authz` and `convex/data` touches
  the database context for a protected table. This turns "no feature reads candidate tables directly" into
  a failing build.
- **AccessLog and AuditLog**, append-only, written in the same transaction as the action. Candidate-visible
  access log reads use the candidate-self path (spec 6.6), which needs only the candidate's identity.
- Candidate self-access paths are separate functions with separate tests, and are never disabled by a
  suspension of hiring activity.

### 4.4 Egress service (2A, slice S4)
`packages/egress` is the only code allowed to make an outbound request. It wraps core's `egress.ts`
classification: resolve DNS, validate every address, **connect to the validated IP** (no re-resolution),
re-validate every redirect, enforce byte and time limits, allowlist schemes and hosts. An ESLint rule and a
CI test ban `fetch`/`http` use outside this package. Tested against local servers: loopback, link-local and
metadata addresses, redirect to a private address, DNS rebinding with a swapping resolver, oversized and slow
responses. It has no callers yet except its own tests (video checks arrive in Plan 3, domain verification
in Plan 4).

### 4.5 Operator console and company review (2A, slice S5)
A small, separate route group for operators: the company review queue with `approved | rejected |
needs-info`, the starting low reveal quota, and company suspension. Least privilege: an operator sees the
company and its job posting, never candidate data. Every operator action and every operator read is
written to the AuditLog. Domain verification itself is Plan 4; this slice reviews companies, it does not
verify domains.

### 4.6 Deletion, retention and restore mechanics (2B, slice S6)
Gated by counsel questions 5 and 7. The mechanism is already specified in 8.3 and is built once answers land:
- Per-candidate **deletion generation** and **tombstone**; every queued job carries its generation and
  re-checks it in the same atomic operation as its write.
- **Deletion ledger stored outside any restorable data store**, so it survives a backup rollback. After a
  restore the ledger is replayed before any data is served; the app fails closed until replay completes.
- Restricted archive for what counsel says must be kept (custody, duration, purge), unreadable by any
  product feature.
- Jurisdiction and applicability data, the nexus rules, and the prerequisite-evidence store that feed
  `EligibilityDecision`.
- **Schema freeze** after review of the answers.

## 5. Data (provisional until 2B)

2A creates only: `users` (Clerk id, role, session-type metadata), `companies` (name, website, review status,
quota, suspension), `memberships` (company, user, role, status), `auditLog`, `accessLog`. Candidate content
(Source, Excerpt, Receipt) is Plan 3, jobs and weights are Plan 4, Evaluations are Plan 5, RevealGrant and
Outbox are Plan 6. Each table is marked provisional in its schema file with a pointer to this section.

## 6. Decisions I need from you

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | Where the deletion ledger lives (2B) | (a) a second, separate Convex project with write-only credentials from the app; (b) an external append-only store; (c) same Convex project | **(a)** for simplicity of one vendor with an actual separation boundary. (c) is rejected: it does not survive a restore, which defeats the purpose. Counsel's retention answers may change this. |
| D2 | Egress hosting | (a) a package called from server code in the app; (b) a separate small service | **(a)** now, because the ban on direct `fetch` plus tests gives the same guarantee with less to run; move to (b) if the platform cannot pin the connection IP. I verify that in S4 before building on it. |
| D3 | Start 2A before counsel answers | Yes / wait | **Yes.** 2A touches none of the gated questions. |
| D4 | UI in Plan 2 | Minimal unstyled shell only / port the lo-fi prototype look | **Minimal shell.** Real screens belong to Plans 3 and 4, built from the prototype. |

## 7. Testing and review

- Every slice is test-first, then reviewed by Codex, and **re-reviewed after every fix until CLEAN**, using the
  existing `scripts/codex-review.sh`. Highest-scrutiny slices (authorization, egress) get an extra adversarial pass.
- **Required acceptance tests for 2A:**
  1. Protected data requested with no role, the wrong role, a removed member, an unreviewed or suspended
     company, a draft job, a blocked company: all denied, on every entry path that exists.
  2. A browser-supplied role or session type is ignored.
  3. Identity fields are never present in a response before an active grant (the grant table exists as a
     stub so the denial is testable now).
  4. The import-boundary and no-direct-egress tests fail when deliberately violated.
  5. All egress cases in 4.4.
  6. Operator actions and reads leave AuditLog entries; an operator cannot read candidate data.
  7. Candidate self-access works while hiring activity is suspended.
- The authorization adapter is added to the mutation sweep so a weakened check is caught.

## 8. Sequence and definition of done

S1 skeleton and CI → S2 identity and roles → S3 authorization layer and logs → S4 egress service → S5 operator
console → *(counsel answers arrive)* → S6 retention and deletion mechanics and schema freeze.

**2A is done** when every acceptance test passes in CI, Codex is clean on every slice, `npm run mutate`
catches every mutation including the new adapter, the dependency check reports no findings, and nothing is
deployed. **Plan 2 is done** when S6 lands and the schema is frozen in the change log.

## 9. Human steps (blocking only where stated)

- Ray: create the Clerk application with LinkedIn OIDC enabled and give me the keys for local `.env.local`
  (never committed). Needed for S2.
- Ray: create the Convex project(s) and log in on this machine. Needed for S3.
- Ray: create the GitHub remote (the plan's secret-scanning step waits on it).
- Ray: send the counsel packet. S6 waits on questions 1, 2, 5, 7. Slices S1 to S5 do not.

## 10. Out of scope for Plan 2

Candidate profile, sources, receipts and approval UI (Plan 3); companies' job posting, clarity check and
weights (Plan 4); extraction, scoring, summaries (Plan 5); Interested, RevealGrant, notifications (Plan 6);
MCP (Plan 7); hardening and launch (Plan 8); billing; any deployment.

## 11. Risks

- **Convex runtime limits** may not allow IP-pinned outbound connections from its default runtime; D2 covers it
  and S4 verifies it first.
- **Counsel changes a provisional table.** Accepted; 2A tables are small on purpose.
- **Clerk LinkedIn OIDC behavior** (profile fields returned, email verification) must be checked against the
  installed Clerk docs in S2 before relying on it.
- **Version drift.** Versions are verified at scaffold time, not taken from this document or from memory.
