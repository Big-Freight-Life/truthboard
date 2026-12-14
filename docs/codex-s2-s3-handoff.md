# Handoff: S2 (identity) and S3 (authorization) are done on `claude/s2-identity`

Read this before building anything that needs a signed-in user, roles, companies, memberships or protected data. It adds to `docs/codex-handoff.md`; where they differ, this file wins for S2/S3 topics.

## 1. What you can rely on

| Need | Use | Notes |
|---|---|---|
| A signed-in user in dev, tests and e2e | the **stand-in session**: `POST /api/test-session` with `{ "subject": "candidate-1" }` | Only exists when `E2E_TEST_MODE=1` and `NODE_ENV` is not production. It mints an identity token only. The role is **never** in the token. A new subject calls `identity/session:chooseRole` (candidate or recruiter) once. Operators are never made this way. |
| What the browser may know about itself | `api.identity.session.current` | Returns `anonymous`, `needs-role`, or `ready` with `role` and `sessionType`. Never the token identifier or user id. |
| Anything that reads protected data | `authorize(ctx, request)` in `convex/authz` | Contract: `convex/authz/contract.ts`. Read `convex/authz/README.md` first. |
| Test fixtures for authorization | `convex/authz/world.test-helper.ts` (`buildWorld`) | Convex-side tests only. |
| The session provider seam in the web app | `apps/web/lib/session/provider.ts` (`AuthTokenSource`) | Depend on this, never on Clerk or the stand-in directly. |

Real Clerk sign-in is **dormant on purpose** (Ray: it goes live last, when he says so). `SessionRoot`, the webhook and the Clerk dev app exist but are not mounted or enabled. Do not mount or enable them, and do not touch Clerk packages, keys or config.

## 2. The authorization contract in one page

- Operations (complete list): `candidate.self`, `employer.maskedCandidates`, `employer.maskedCandidate`, `employer.identity`, `operator.companyMetadata`, `operator.companyQueue`, `operator.manageCompany`, and (Z1, rev 8 roles) `employer.share`, `employer.sharedCandidate`, `employer.comment`, `employer.interviewFeedback`, `employer.jobRequest`, `employer.companySettings`, `employer.jobs`, `employer.results`, `employer.resultsSummary`, `employer.inviteTallies`, and (Z2, rev 9) `instance.settings`, `operator.aiConfig`, `operator.support`, `operator.reports`, `operator.dataRequests`, `operator.policies`, `employer.candidateRequest`, `employer.humanRating`, `employer.companyDataRequests`, `employer.writingStyle`, `employer.branding`, `employer.email`, `self.notifications`, `self.policyAcceptance`, `self.account`, `public.status`, `public.policyVersions`. See `convex/authz/README.md` for who gets each.
- `authorize` returns `{ allowed: true, capability }` or `{ allowed: false, reason }`. Throw `new ConvexError(FORBIDDEN)` on a denial and **never expose `reason`** to a client.
- The company always comes from the job. Never accept a company, role, session type or approval flag from the browser.
- Call `authorize` in the **same query or mutation** as the read.
- List reads must apply `candidateGate` (exported from `convex/authz/index.ts`) to **every row, on every read**. `employer.maskedCandidates` only proves the recruiter may review the job; it does not vet each candidate.
- Candidate self-access (`candidate.self`) is separate and works while hiring is suspended, the candidate is hidden or blocked, or no eligibility decision exists.
- Operators have no candidate-data operation at all.
- **Changed since first publish (5a3b840):** `job_company_mismatch` was removed and `company_not_found` added to `DenyReason`.

## 3. Rules that will fail your build if you break them

- **Import boundary** (`scripts/import-boundary.mjs`, enforced by `npm test`): outside `convex/authz/`, the database handle may only appear as `ctx.db.query("table")` or `ctx.db.insert("table", ...)` with a plain string literal naming a **non-protected** table. No aliasing or destructuring of `ctx.db`, no `.get/.patch/.replace/.delete`, no `normalizeId`, no computed table names, no protected table names (except inside `v.id("...")` validators). Protected tables: `companies`, `memberships`, `jobs`, `candidateSettings`, `blocks`, `revealGrants`, `eligibilityDecisions`, `auditLog`, `accessLog`, and (Z1) `jobAccess`, `shares`, `comments`, `interviewRounds`, `interviewFeedback`, `jobRequests`, `companySettings`, `revealOks`, `inviteLinks`, `inviteTallies`, `reportTimes`, `instanceSettings`, and (Z2) every rev 9 table listed in `Z2_TABLES` in that script (IN1, RC1, CP1, JM1, AG1, AG2, NT1, RQ1, DR1, SP1, RP1, AC1, HR1, OR1, WS1).
- **Test files** may name any table only if they never reach the Convex server module at runtime (no import, re-export, dynamic import or `require` of `_generated/server` or `convex/server`; type-only imports are fine).
- **Logs** are written only by `convex/authz/logs.ts` (insert-only, hash-chained, in the caller's transaction). Never patch or delete a log row.
- **Stand-in leak test** builds with `E2E_TEST_MODE=1` and scans the whole output. Do not import `apps/web/lib/session/stand-in.ts` from shipped code; the shipped gate is `stand-in-gate.ts`.
- **OAuth**: no `oauth_...` strategy name may appear outside `apps/web/lib/config/flags.ts`.

## 4. For S5 (operator console): the backend is ready

Claude added the operator company functions in `convex/authz/operatorCompanies.ts`. Call them from the S5 UI; do not write company status, quota or grants yourself (the import boundary forbids it anyway). All are public Convex mutations under `api.authz.operatorCompanies`, each authorizing, changing state and writing its audit entry in one transaction. A non-operator gets the opaque `forbidden` error and nothing changes or is logged.

| Function | Args | Rule |
|---|---|---|
| `queue` | `{ status? }` | Company metadata only (id, name, website, domainVerified, status, revealQuota). Audited. |
| `view` | `{ companyId }` | Company, job (id, status) and membership-role counts. No people, no candidate data. Audited. |
| `review` | `{ companyId, outcome, reason }` | `outcome` is `approved`, `rejected` or `needs-info`. Only from `unreviewed` or `needs-info`; otherwise `invalid_transition`. |
| `setQuota` | `{ companyId, quota, reason }` | Integer within `REVEAL_QUOTA_BOUNDS` (provisional 0 to 50, Ray to confirm); otherwise `quota_out_of_bounds`. |
| `suspend` | `{ companyId, reason }` | Remembers the previous status and revokes the company's active reveal grants permanently. |
| `reinstate` | `{ companyId, reason }` | Only from `suspended`. Returns to the remembered status (`needs-info` if unknown, never straight to approved). **Never restores revoked grants**, and also revokes any grant created during the suspension. |

Operator reads are mutations only because every read must leave an audit entry. Every write needs a non-blank `reason` (`reason_required`). Errors you can show: `forbidden`, `invalid_transition`, `quota_out_of_bounds`, `reason_required`.

## 4a. For C1 and the candidate domain

Candidate data lives in `convex/candidate/` (yours to build). The boundary check gives that folder exactly this access:

- **Tables:** `sources`, `excerpts`, `receipts` (add them to `convex/schema.ts`; ask Claude before adding another candidate-owned table, because the owned-table list in `scripts/import-boundary.mjs` must name it). Only `convex/candidate/**` and `convex/authz/**` may name them. In `convex/candidate/**` you may also use `users`, and `ctx.db.get/patch/replace/delete` by id. Every `v.id("...")` in that folder must name an owned table or `users`.
- **Guard:** every exported public `query`, `mutation` or `action` in `convex/candidate/**` must call `requireCandidate(ctx)` (from `convex/authz/candidate`) before anything else. It returns `{ candidateId }` from the verified session. **Never accept a candidate id from the browser**, and scope every read and write to that id. Internal functions are exempt.
- **Never** read or write candidate-owned tables from anywhere else. Employer-side masked views (R1) come later through `convex/authz` readers; nothing in your slice exposes receipts to recruiters.
- **Tests you must write**: for every public function, (1) refused for anonymous, recruiter and operator callers with `forbidden`, (2) a second candidate can neither read nor change the first candidate's rows (cross-candidate isolation), and (3) the behavior still works when the candidate is hidden, blocked or ineligible (self-access stays open). Add your Convex candidate files to the mutation sweep (`MC` in `packages/core/scripts/mutate.py`) so removing a guard or a scope check is caught; Claude reviews those entries.
- Core owns the rules (`approve`, `reject`, `withdraw`, `invalidate`, `reviseReceipt`, `checkApprovalCapacity`, `resolveWorkDate`). Call it; do not re-implement it. The 12-receipt cap must be enforced atomically inside the approving mutation.

## 4b. Rules learned in C1 (read before C2, C3, C4)

- **Core must run in the Convex default runtime, which has no Node built-ins.** `@truthboard/core` and anything imported by `convex/**` must not import `node:*`, `crypto`, `fs` and the like (a core test, `packages/core/test/sha256.test.ts`, fails if one appears). Use `sha256Hex` from `packages/core/src/sha256.ts` for hashing. `convex-test` runs in Node and will NOT catch this: a Convex function that bundles locally can still fail `npx convex dev`, so Claude runs a real local deploy as part of review.
- **Receipt hashes are server-computed.** `revise` takes only `claim` and `excerptIds`; `viewHash` and `inputsHash` are derived from the stored content (`convex/candidate/hashes.ts`). Never accept a hash from the browser. `approve` takes the `viewHash` the candidate was shown (read it from the receipt) and fails if the content changed since.
- **Validation records are a trust boundary.** Approval needs a server-created citation validation record on the receipt. Only `convex/candidate/validation.ts` may write a non-null `validation` (the boundary check rejects it anywhere else; clearing it with `null` or forwarding `row.validation` is fine). T1 (extraction and receipt proposals) builds that file as an internal mutation that verifies the citation itself; C2 does not write validation records, and no public function may create one.
- **Every public builder in `convex/candidate/` needs `requireCandidate`**, however it is declared, aliased or exported (`export { x as y }`, default exports and `import { query as q }` are all checked).
- **`inputsHash` binds each excerpt's id, snapshot, location and date inputs**, not just the snapshot hash. If C2 adds an input that validation or scoring depends on, add it to `convex/candidate/hashes.ts` and its tests.
- **`convex/_generated/` must be regenerated** (`npx convex dev --once` against the local deployment) whenever Convex functions or tables change, and committed. Your sandbox cannot run it: say so in your report and Claude regenerates it. Do not cast Convex function references to `any` to work around stale generated types.
- **Convex module file names may contain only letters, digits and underscores** (no hyphens or spaces, in file or folder names). `convex-test` does not enforce this but a real push does; `scripts/tests/import-boundary.test.mjs` now fails the build for a deployed module with a bad name. Use `ingestLogic.ts`, not `ingest-logic.ts`.
- **Never parse untrusted content with a backtracking regex.** A page of unclosed tags made a regex-based HTML stripper run for minutes on 1 MiB, and candidates choose the URLs. Use a single linear pass (see `extractPlainText` in `convex/candidate/ingestLogic.ts`) and add a hostile-input timing test for any new parser.
- **A refresh of unchanged content must not invalidate receipts**: compare the snapshot hash before replacing excerpts.
- **Tests that must fail, not crash.** Assert on outcomes (`expect(await outcome(call)).toBe("ok")`), never a bare `await` of a mutation that might throw, and never turn every error into one expected string. The mutation sweep treats a crash as "not killed".

## 4c. For C2 (sources and ingestion), as scoped now

**In scope (C2a):** candidate-added **generic HTTPS link** sources, fetched through `@truthboard/egress`, with the source status machine (`pending`, `ingested`, `failed`, `unreadable`, `stale`, `removed`) and a candidate-visible message for every failure.
**Deferred, do not build:** video sources (gated by the V0 spike, which is still an empty template), GitHub and GitLab connect (OAuth, deferred until Ray enables auth), document upload with a sandboxed parser (needs the isolated-origin and storage decisions, planned as C2b), and receipt proposals or validation (T1).

Rules:
- **Public entry points** live in `convex/candidate/` and call `requireCandidate(ctx)` first like every public function there. Validate the URL with core's `validateGenericHttpsUrl` before inserting the `pending` source, then schedule the fetch with `ctx.scheduler.runAfter(0, internal....)`.
- **The fetch is a Convex Node action** (a file starting with `"use node"`, which may export only actions) that calls the pinned `@truthboard/egress` client (`createEgressClient`) with hard caps (bytes, timeout, redirects). It never uses `fetch`, `http` or any network API directly; the lint rule and CI tests forbid it. Queries and mutations live in a separate file because a `"use node"` file cannot contain them. Keep the fetch-and-extract logic in a plain function that takes the egress client as an argument so tests can inject a fake one; real network is not available in tests.
- **Internal functions** (`internalMutation`, `internalAction`) are not public and do not call `requireCandidate`, but they receive `candidateId` and `sourceId` as trusted arguments from your own scheduler call and must still check `source.candidateId === candidateId` and the current status before writing.
- **Apply results with a re-check.** The action fetches, then calls an internal mutation that re-reads the source and applies the result only if it is still `pending` or being refreshed and not `removed`. A source removed while a fetch was in flight must stay removed and store nothing.
- **Fetched content is untrusted data.** Store extracted plain text only, never HTML, scripts or styles. Accept only text content types (HTML or plain text), cap the stored size and the number of excerpts, drop active content, and reject anything unreadable as `unreadable` with a message, not an empty success. Never follow non-HTTPS redirects. Store the content hash of the snapshot; `excerpts` carry their `snapshotHash`, `location` (for example `p1`) and date inputs per the C1 schema.
- **Removing a source** (`removed`) must immediately invalidate every receipt that depends on it, using core's `invalidate`, and delete or hide its excerpts from the candidate's lists. A removed or changed source never leaves an approved receipt standing.
- **Failure messages:** map every egress error code and HTTP status class to a specific candidate-visible message (blocked address, not reachable, too large, not text, timed out, and so on). Never show a raw error, and never end in a silent success with zero excerpts.
- **Fetch generations, rate and recovery (added after review):** every (re)fetch carries a generation stored on the source (`fetchGeneration`, `fetchRequestedAt`); `applyIngestion` drops a result whose generation is not the current one, so a late result from an older fetch can never overwrite a newer one. `refresh` is limited by a cooldown and a source stuck `pending` can be refreshed after a timeout; a daily new-source limit counts removed sources too, so add-and-remove cannot loop fetches. Constants live in `sourceLimits.ts` and are pinned by a test. Any new way to trigger a fetch must go through the same generation and rate rules.
- **Tests:** every SSRF case from the egress package reached through your public entry point (loopback, link-local, metadata address, private and IPv4-mapped IPv6, redirect to a private address, DNS rebinding, oversize, slow, non-HTTPS), each failing closed with a status and message; the removed-while-fetching race; cross-candidate isolation and forbidden callers for every public function; removal invalidating approved receipts; idempotent re-ingest. Add the new files to the mutation sweep as before.
- **Provisional bounds (Ray to confirm):** at most 50 sources per candidate, 1 MiB fetched per source, 200 excerpts per source. Read them from one constants file so they are easy to change.

## 4d. For C2b-1 (document originals), as decided with Ray

**Decision:** Truthboard keeps the candidate's **original uploaded file** as private, immutable, hash-bound evidence (a receipt is only as good as the ability to check it against the source) and parses it into excerpts. **No file is ever served in this slice**: not to recruiters, not back to the candidate, so no file origin and no URLs. Recruiter access to originals (reveal grant plus the candidate's per-file approval, isolated origin, authorized proxy) is a later slice.

**In scope:** plain text and Markdown end to end (upload, private original, parse, excerpts); the document parser interface; upload tickets and registration; the document source status machine with candidate-visible messages; deleting the original when the source is removed. **PDF is recognized but off**: it routes to a sandbox parser adapter that Claude wires later (a disposable microVM sandbox needs credentials from Ray), so a PDF upload today ends `failed` with a clear message, behind the same interface. **Out of scope:** the sandbox adapter, DOCX, zip and LinkedIn exports, OCR, any UI (C3), serving or previewing originals, reparsing.

Design (follow it; stop and report if it does not fit):
- **New package `packages/documents`** (framework-free, no Node built-ins, pinned dependencies only, its own README and tests, added to the AGENTS.md layout): a `DocumentParser` interface `parse(bytes, limits) -> { ok: true, text, pageCount? } | { ok: false, code }` with error codes such as `unsupported_type`, `binary`, `empty`, `too_large`, `too_many_pages`, `encrypted`, `corrupt`, `timeout`, `parser_unavailable`; **type detection by magic bytes and content, never by the client's extension or MIME** (`%PDF-` is PDF; anything else that is not valid UTF-8 text, including zip `PK`, executables, images and anything with NUL bytes, is rejected); a pure text parser (strict UTF-8, strip BOM and control characters, normalize newlines, cap characters); a PDF route that returns `parser_unavailable` unless an adapter is injected; and a fake parser for tests. Markdown and text are stored as plain text and must be escaped when rendered later; do not interpret HTML inside them.
- **Convex (`convex/candidate/`)**: `requestUpload` (guarded; creates an `uploadTickets` row and returns `ctx.storage.generateUploadUrl()`; at most 5 open tickets, tickets expire after 1 hour, new uploads share the daily new-source limit); `registerUpload({ storageId, fileName })` (guarded; consumes exactly one open, unexpired ticket of that candidate; checks `ctx.storage.getMetadata` size against the cap and **deletes the stored file** if it is over the cap or the storage id is already registered; stores `sha256` from the metadata as `contentHash`, `byteSize`, a sanitized `originalName` (no path separators, controls or leading dots, at most 120 characters) and the detected type; creates a `kind: "document"` source in `pending` with `fetchGeneration` 1; schedules the parse). The parse runs in an internal action that reads the original with `ctx.storage.get`, calls the parser, and applies the result through the **same generation-checked apply mutation as links** (generalize `applyIngestion` to handle `document` sources; keep its re-check, invalidation of dependent receipts, excerpt caps and snapshot-hash logic).
- **Never** call `ctx.storage.getUrl` (the boundary check fails the build) and never put `storageId` in any value returned to the browser: `sources.list` must omit it for every source kind. Only `convex/candidate/**` and `convex/authz/**` may use `ctx.storage` (the boundary check enforces it).
- **Removal** of a document source deletes the stored original and clears `storageId`, keeping `contentHash`, `byteSize` and `originalName` as a tombstone, and still deletes excerpts and invalidates dependent receipts. (Provisional: the retention schedule for originals is for counsel in S6; this default favours candidate control.)
- **Failure messages:** a specific candidate-visible message for every parser error code, including a clear "PDF uploads are not available yet" for `parser_unavailable`. Never a silent success with zero excerpts.
- **Limits (provisional, one constants file `documentLimits.ts`, pinned by a test, Ray to confirm):** 10 MiB per file, 50 pages (PDF, later), 30 s parse time, and the same excerpt and stored-character limits as links.
- **Tests (in addition to the C1 and C2a rules):** guard and forbidden-caller tests for every public function; ticket rules (reuse, expiry, other candidate's ticket, the open-ticket cap); oversize and duplicate-registration cleanup (the stored file is gone); type detection with spoofed extensions and MIME (a PDF named `.txt`, an executable named `.md`, a zip, NUL bytes, invalid UTF-8, a UTF-8 BOM); hostile-input timing for the text parser; the original deleted on removal; `storageId` never in `list`; parse results applied only for the current generation; cross-candidate isolation of storage ids (register another candidate's file id).
- **Mutation sweep:** entries for each guard, scope check, size and ticket check, type-detection branch, tombstone and cleanup step.

## 5. Known limits (tracked, not bugs to fix in your slice)

- The future reveal-grant creation path must reject any company that is not `approved` (backstop: `reinstate` revokes grants made during a suspension).
- No capability-taking data readers exist yet. The slice that adds a protected table adds its reader inside `convex/authz/`, with a test that removing `authorize` breaks it, and a mutation-sweep entry (`MC` in `packages/core/scripts/mutate.py`). Ask Claude to review that part.
- The audit log's newest entries can be truncated undetectably until an external checkpoint exists (2B). Pseudonymizing access-log entries after a deletion must keep the chain verifiable (S6 / deletion).
- The webhook acknowledges verified events and does nothing else; sync and deletion handling arrive with the slices that own them.
- Eligibility is a deny-by-default stub (no row means denied) until the counsel-signed `EligibilityDecision` (S6).

## 6. Commands that prove it

`npm run lint`, `npm test`, `npm run mutate` (core plus the Convex authz adapter, ~20 minutes), `npm run e2e`, `npm run e2e:production`, `npm run check:production-build` after `E2E_TEST_MODE=1 npm run build`.
