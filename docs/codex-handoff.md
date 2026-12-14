# Truthboard: build handoff for Claude agents

> **This is now the build handoff for Claude agents** (owner decision, 2026-12-13). The builders and reviewers are Claude agents, not Codex. The file keeps its old name so existing links work. Start with `docs/agent-handoff.md`, the short entry point for an agent picking up a slice.

Read this whole file before doing anything. It is the plan, the rules and the definition of done.

## 1. What Truthboard is

A U.S.-only job board where candidates approve masked evidence of AI skill (receipts), and recruiters review that evidence against a job. A person makes every hiring decision.

Non-negotiable principles (full text: `docs/superpowers/specs/2026-11-05-truthboard-design.md`, section 1a):

- **Score the evidence, never the person.** No combined score. No sort by score. No auto-reject. No "fit", "qualified", "recommended" or "rejected" wording about a person.
- **Neutral order.** Lists use `neutralOrder` from core, with one seed per recruiter session.
- **Evidence groups** are "Enough evidence" and "Not enough evidence yet". Never "Limited".
- **Confidence labels** are High, Medium, Low. Never "Moderate".
- **Identity is masked until a recruiter clicks Interested.** Name, photo, LinkedIn, channel and source URLs must not appear in any server response before an active grant for that recruiter, company, job and candidate. Test payloads, not the screen.
- **Candidates control evidence.** Max 12 approved receipts. Any edit or withdrawal invalidates dependent scores immediately.
- Pre-reveal, a channel is "channel-linked", never "verified".
- (rev 8) **Hiring managers always see the masked view**, even after a recruiter revealed the person. A reveal belongs to one recruiter and one job.
- (rev 8) **Counts, never people**, for invites, sources, referrals and results, with small counts (under 3) hidden.
- (rev 8) **Nothing internal reaches a candidate**: decisions and notes, comments, interview feedback, job requests and settings stay employer-side. Candidates get only fixed updates, sent on the recruiter's Send.
- (rev 8) **No score theatre anywhere new**: Compare, interview feedback, the evidence check and the usability review have no totals, winner, stars, grade or hire button, and gaps are shown as gaps.
- (rev 9) **One rule shows ratings**: AI ratings show only where the job's state is on in the operator's states list, no audit pause is in force, and the candidate hasn't asked to be considered without AI ratings (`showRatings`). Otherwise the screen shows the evidence by requirement.
- (rev 9) **Any provider, model, threshold or question-set change pauses AI ratings everywhere** until a new bias audit is recorded, and notifies companies and affected candidates.
- (rev 9) **Never search the open web about a person.** The agent reads only links and files the candidate supplied.

## 2. Read first

1. `docs/superpowers/specs/2026-11-05-truthboard-design.md` (main spec, rev 9; the rev 8 sections are 2b, 5a, 6a-6i, 8.5 and 13a; the rev 9 sections are 14.1-14.9)
2. `docs/superpowers/specs/2026-11-08-plan-2-app-skeleton-design.md`
3. `docs/ats-integration-workflow.md`
4. `packages/core/src` and its tests. The rules already exist and are tested. **Call core. Do not re-implement it.**
5. `prototype/README.md`. The prototype in `prototype/` is the **design reference only**. Do not reuse its state, router, `innerHTML` rendering or fixtures. Its `test.mjs` encodes the owner's rules: port the relevant tests with each slice.
6. `docs/design-system.md` (tokens and components: Fluent 2 structure, Truthboard look).

## 3. Who does what

The builders and reviewers are Claude agents (owner, 2026-12-13). Ray is the only person who merges, signs off security-critical work and handles live keys.

| Area | Owner |
|---|---|
| Every slice not listed below (UI, domain, plumbing, spikes) | **Claude agent (builder)**, reviewed by a **Claude agent (reviewer)** that did not write it, then the merge gate |
| Security-critical: `convex/authz` (S3, Z1, Z2 and the authz readers for every protected table), the identity adapter and Clerk and Convex connection (S2, ID1, AC1 sessions), the reveal grant transaction (R2), MCP auth (M1), keys and secrets, each judgment adapter's egress, host allowlist and live suite (A0, JM2), email provider and storage scanning setup (EM1, FS1) | **Claude agent (builder), security-critical**: a **separate** Claude agent (reviewer) reviews adversarially, and **Ray signs off** before merge |
| Live keys, Convex Cloud, Clerk, Vercel, enabling OAuth, deploys (F1, L0) | **Ray** only |

**S2 and S3 are done (branch `claude/s2-identity`, merged): read `docs/codex-s2-s3-handoff.md` before building anything that needs a user, a role or protected data.**

Builder agent boundaries (hard):

- Never handle live keys: no Clerk, Convex Cloud, Vercel, Jev, Gemini or email-provider key in the repo, a prompt, a log or a test. Live-API suites are opt-in, never run in CI, and are run by Ray.
- Do **not** edit Clerk config, middleware or webhook files, the identity adapter or `convex/authz` unless the slice is marked security-critical and you are its assigned builder.
- Do **not** run `convex deploy`, `vercel`, or create cloud resources. Build against the **local Convex deployment** and the **stand-in identity provider** (`convex/identity/authProviders.ts`). Convex tests run locally with `convex-test`.
- Authorization reads generic identity claims (user id, company membership, role) and never references Clerk. Clerk-specific features sit behind the identity adapter (ID1) with a stand-in until F1.
- OAuth (LinkedIn, Google, GitLab, GitHub) stays **off** until Ray approves. Never switch it on.
- All outbound requests go through `packages/egress`. Only `packages/judgment` talks to a judgment provider.
- Merge only through `scripts/merge.sh`, with a person at the terminal. Never push to `main`, deploy or start S6.

## 4. Decisions already made (apply as written)

- Roles: platform role on users (`candidate`, `recruiter`, `operator`) plus company role on memberships (`admin`, `recruiter`, `hiring_manager`). **Rev 8 (2026-12-13) adds `hiring_manager`** (spec 6b); it lands with Z1. The Reviewer role was dropped (spec 13a); any `viewer` rows read no candidate data.
- No per-job member restrictions in Plan 2. Members see every open job of their company. **Rev 8 exception:** hiring managers are job-scoped. Whether other roles get per-job access (the prototype's invite offers it) is open (spec 13a item 5).
- Add `needs-info` to company status. It behaves like "unreviewed": no candidate data, no reveals.
- Company suspension revokes grants permanently. Reinstatement and unblock never restore them.
- Audit log is insert-only with a hash chain per entry.
- Operators read company, membership and job metadata only. Never candidate data.
- If consent text changes, the candidate is hidden until they re-accept. Self-access stays open.
- If Convex cannot pin the connection IP for egress, move to a separate egress service without further approval.
- After account deletion: export is offered first; afterward only a receipt tied to the tombstone.
- Stand-in session: compiled only outside production and only when `E2E_TEST_MODE=1`; refused whenever a production Clerk key is present; sets session type server-side; can never create an operator.
- Free-email recruiters can sign in but cannot create or join a company until a verified work domain matches.

### Owner decisions of 2026-12-13 (spec rev 8)

The prototype is settled. Apply these as written; details and section numbers are in the spec.

- **Requirements (6a, 7.2):** four core requirements (AI tool depth, Shipped work, AI judgment, Recency) on every job, locked, emphasis 10-50%. Up to four employer requirements, 5-20% each, 30% together, labelled "not yet audited". Person-describing wording blocks publishing. Counsel conflict recorded in spec 8.5 C1: the reviewer gate is not removed.
- **Open source only (2b, 2026-12-13):** Truthboard is Apache-2.0 software that operators run themselves. No pricing, plans, billing, payment or pilot anywhere. Keep the quiet safety limit of 100 reveals per company per day (abuse control, never sold). An instance setting chooses single company (default: the company is approved at setup, no approval queue) or multiple companies (operator approves each company).
- **Invites (6c):** one link per job; totals only, never who responded; optional, with another way to show skills; sources and referrals are counts only with suppression under 3; referrer naming needs the referrer's opt-in and the candidate's choice; "opened" is a page visit, "started" is pressing start.
- **Roles (6b):** Admin, Recruiter, Hiring manager, Reviewer. Hiring managers see only shared candidates, always masked; comment, compare, give interview feedback; can't reveal but can ask the recruiter. Job requests approved by an Admin or the named approver.
- **Job requests (6d):** draft, submitted, changes, approved, declined, withdrawn. Approval creates an unpublished draft job. Declined or withdrawn requests are restarted as a new draft, never reopened.
- **Interviews (6f):** rounds per job with interviewers and focus requirements; feedback only after a reveal, per requirement Supported / Partly / Not shown / Not covered with a note; no overall score or hire button; assigned interviewers see others' notes only after giving theirs; employer-internal.
- **After Interested (6g):** Next step panel; fixed candidate updates sent only on Send; closing a job tells everyone who shared work ("role filled" or "role closed"); candidates see Viewed, including hiring-manager views.
- **Compare (6e):** up to 3, picked from Review; neutral order; no totals or winner; gaps as gaps; no emphasis percentages.
- **Candidate extras (5a):** "Explain this work" note, GitHub authorship signal (a signal, not proof), interview questions per sample (never shown to candidates), evidence check, proof-of-work link (named or hidden, can be turned off), faster first run, and a private usability review from the profile's portfolio link (NN/g's 10 heuristics, candidate-only, never part of any assessment; recruiters see the portfolio link only after Interested).
- **Company settings (6h):** roles matrix, approvals (including an optional second OK before a reveal), templates with locked required lines, defaults, audit log. **Results (6i):** counts and timings only, time saved labelled an estimate.
- **Frappe HR** was a reference for ideas only, never code (GPL-3.0). The backend stays Convex.
- **Order:** prototype first; real auth goes live last; keys are added at the end.

### Owner decisions of 2026-12-13 (spec rev 9)

Apply these as written; details are in spec section 14.

- **Open source only.** Apache 2.0, the name and logo an unregistered ™. No hosted service, pricing, billing or pilot. The project stores no data; the operator runs each copy, and the legal pages are templates for that operator. Nothing built may assume a central Truthboard service.
- **Stack.** Convex backend, Next.js App Router in `apps/web`. Default hosting: Vercel, Convex Cloud and Clerk. A fully in-house option (Docker for the app, self-hosted open-source Convex) comes late as setup files (DK1). Agents build everything against a local Convex deployment and the stand-in identity provider; the owner connects the live services and keys in the final phase (F1).
- **Backend plumbing** the prototype can't show (schema and migrations, the identity adapter, scheduled jobs, email delivery, file storage and scanning, egress robots.txt and allowlists, rate limits, observability and backups) has its own slices with acceptance tests: build plan Phase 1c and Phase 7.
- **Instance company mode.** `single` (default for a new instance) or `multiple`, an instance setting read by company approval (IN1).
- **Platforms.** Employer and operator workspaces are desktop only; candidate and public pages are phone-friendly; an employer mobile app is later.
- **Judgment provider abstraction.** Judgments go through one provider interface in `packages/judgment`. TypeSafe System One (Jev, pinned `jev-1.14.0`) is the default; Google Gemini Decision 1 is a second adapter. The question set is provider-neutral (yes/no, single-select, rubric); each adapter maps it. Both adapters receive only the masked state builders' output. Each Evaluation records provider, model, question-set version and thresholds.
- **The Judgment model has no free prompt.** Only typed questions, versioned in `packages/judgment/questions/`. A new question-set version publishes only with a change note and the synthetic evaluation set at or above the target. Thresholds move only within guarded bounds (yes 0.60-0.90, no 0.10-0.40).
- **The Agent (writing assistants).** The operator configures the job description assistant, the criteria assistant (rubric levels), evidence gathering and masking. **Locked rules live in code**, never as editable or stored text, and are composed first; locked tools ("Publish or apply changes" off, "read via egress" on) and locked guardrails can't be changed by any API. **Operator instructions, knowledge, tools, guardrails, model and tests are stored versioned**: an edit is a draft, publishing needs every test passing and a note, versions can be compared and rolled back (a rollback is a new version). No assistant applies anything: every output is a draft a person accepts.
- **Company Writing style** feeds the job description assistant only. It never reaches evidence gathering, the criteria assistant, any judgment state or any candidate view. Test the composed prompts and states.
- **Audit pause.** Any provider, model, threshold or question-set change pauses AI ratings everywhere until a new bias audit is recorded, and notifies companies' Admins and affected candidates.
- **AI ratings by state** come from an operator-managed list (replacing the code constant), still gated by the audit pause.
- **Trend suggestions** cite an operator-managed source with a review date; stale or retired entries are never shown.
- **Changed accepted rubric levels** re-evaluate the job's candidates; ratings against old levels aren't shown.
- **"Is this you?" open-web finds are dropped.**
- **Requests about a job** (human review, accommodation, without AI ratings) go to that job's employer, who reads masked evidence and records the outcome; the operator sees status and age, never evidence. Data requests have fulfilment steps (export, deletion under the 4-year rule, correction) and "Ask the company".
- **Email** comes from `[Operator sending domain]` through the outbox and `packages/egress`; the invite email is always sent and always carries an unsubscribe line; company branding applies to the invite page and emails only.

## 4a. Code organization: separation of concerns, easy to find

The test is: a new human or agent can find where any piece of code belongs in under a minute, and there is exactly one place for it. Layout:

```
truthboard/
  AGENTS.md            map of the repo, commands, rules (CLAUDE.md just points here)
  apps/web/            frontend only: Next.js routes, components, styles, client hooks
  convex/              backend only: schema, queries, mutations, actions, http routes
    authz/             the ONLY code that reads protected tables (security-critical)
    data/              typed data access used by authz
    <domain>/          one folder per domain: candidates, receipts, jobs, companies, operator, ...
  packages/core/       pure rules (no I/O, no framework). Already exists.
  packages/egress/     the ONLY code that makes outbound requests
  packages/judgment/   the ONLY code that talks to a judgment provider: the provider interface, the Jev and Gemini
                       adapters, typed questions, state builders, fake clients
  packages/documents/  framework-free document parser interface and pure text parser
  prototype/           design reference only. Never imported by real code.
  tools/               vendored tooling (web-test-loop)
  docs/                specs, plans, this handoff
  scripts/             repo scripts (gate, review, merge, check-deps, mutate)
```

Rules:

- **Frontend never contains business rules.** It renders what the backend returns and calls core only for pure display logic. Authorization, masking, scoring, reveal and eligibility decisions live in `convex/` and `packages/core`.
- **Backend never imports from `apps/web`.** `apps/web` may import from `convex/_generated` and `packages/core`. `packages/core` imports nothing from the apps. Enforce with the import-boundary test, not by convention.
- **One folder per domain, not per file type.** `convex/receipts/` holds that domain's schema, queries and mutations together. Do not create global `utils/`, `helpers/`, `lib/` or `common/` dumping grounds. A helper lives next to its only user, or in `packages/core` if it is a pure rule.
- **Schema, indexes and migrations (SC1).** A domain's tables live in `convex/<domain>/schema.ts` and are composed in `convex/schema.ts` (a table defined twice is refused). Every `db.query(...)` goes straight to `.withIndex(...)` or `.withSearchIndex(...)`; a repository check enforces it. A data migration goes in `convex/authz/migrations.ts` with its own test; see `convex/authz/README.md`.
- **Tests live beside what they test** (`foo.ts` and `foo.test.ts`), with end-to-end specs in `apps/web/e2e/` named by feature.
- **Predictable names.** File names say what is inside. One exported concept per file where practical. No `index.ts` that re-exports a whole folder except package entry points.
- **Every top-level folder and every `convex/<domain>/` has a short `README.md`**: what lives here, what must not, and where related things are. Keep `AGENTS.md` current when the layout changes. A slice is not done until its folder README is accurate.
- **Where something goes is decided once.** If a piece does not clearly fit, stop and ask Ray instead of inventing a new top-level folder.

Convex lives at the repo root in `convex/` (decided in S2). Do not move it.

## 5. Order of work

**The full ordered plan is `docs/codex-build-plan.md` (P0 through launch, with owners, dependencies and done-conditions). It governs order. The notes below add detail for the first slices.**

**P0. Prototype corrections** (standalone, cheap, do first). Fix in `prototype/` only:

- "Reveal profile" becomes "Interested" (spec term). "Limited" badge and tab become "Not enough evidence yet". Candidate-preview "Moderate"/"Limited" become High/Medium/Low.
- "Verify this channel" copy becomes "channel-linked" only.
- Neutral-order seed is per session, not persisted.
- Accessibility: `#toast` hidden/`inert` when dismissed and cleared on route change; return focus to the trigger after the approve dialog confirms; `aria-label` with the item name on repeated Edit/Close/View/Reopen/Withdraw buttons; candidate cards as list items with a real button or link, not buttons containing headings; tap targets at least 44px (or 24px with spacing) at 390px; announce add-evidence URL errors (`aria-invalid`, `aria-describedby`); unique page titles per Settings, Activity and Admin tab; fix the 4.36:1 "Candidate" header contrast.
- Run `node --test prototype/test.mjs` before committing.

**S1. Skeleton and CI.** Create the section 4a layout with its `AGENTS.md` and folder READMEs. `apps/web` (Next.js App Router, strict TypeScript, health route, security headers, no feature code), `apps/*` added to workspaces, CI additions, vendored web-test-loop (section 6). No Clerk or Convex dependencies yet. Verify current package versions against the registry and pin them exactly. Read the installed Next.js docs in `node_modules/next/dist/docs/` before writing Next.js code. Create failing stubs for: import-boundary test, no-direct-fetch test, stand-in-absent-in-production-build test.

**S4. Egress service** (`packages/egress`, server-only). Follow Plan 2 section 4.4 exactly. Table-driven attack cases are required: loopback, link-local, metadata, IPv4-mapped IPv6, redirect to private address, DNS rebinding with a swapping resolver, oversized and slow responses, non-HTTP schemes. Verify Convex IP pinning first; if it cannot, build the separate-service variant.

**S5. Operator console** (done; after S3). Company review queue, quota bounds, suspension, every action and read audited. Operators never see candidate data.

**Then UI slices (Plans 3 and 4)** built from the prototype's look: candidate evidence and preview, recruiter review grid, job editor, onboarding consent. Gaps the prototype does not yet show are listed in `docs/codex-handoff.md` section 8.

S6 (deletion and retention, schema freeze) is **blocked on counsel**. Do not start it.

## 6. Testing: web-test-loop

Use the web-test-loop scripts (repo `Big-Freight-Life/web-test-loop`). Vendor a pinned copy into `tools/web-test-loop` and record the commit SHA in `tools/web-test-loop/VERSION`. Run scripts from inside the checkout. Config goes in a committed `.web-test-loop.conf` (port 3217, offline test keys only, `E2E_TEST_MODE=1`, workspace-aware commands). Playwright config reads `WTL_PORT` and `WTL_BASE_URL` and uses `reuseExistingServer: !process.env.CI`.

Rules from the skill:

- One warm server per checkout. Do not start ad-hoc dev servers or write throwaway Playwright scripts. Do not kill processes you did not start.
- Run only what you touched while working. Full suite once per batch.
- **Look at the screenshots yourself.** `shot.sh` also fails on console errors, 5xx and horizontal overflow.

Per-slice checklist, in order:

1. Write the failing test first, then the code.
2. `zsh tools/web-test-loop/loop.sh unit`
3. `zsh tools/web-test-loop/loop.sh e2e <specs touched>`
4. `npm run typecheck`, then `zsh tools/web-test-loop/loop.sh check`
5. `zsh tools/web-test-loop/shot.sh <changed pages>` and look at the images
6. `npm run mutate` if core or the authorization adapter changed
7. Commit and open a PR, have a separate Claude agent (reviewer) review it, then run the gate (`scripts/gate.sh <PR>` and the independent review `scripts/review.sh <PR>`) until there are no blocking findings
8. Confirm `git status` shows no `.env*` or generated files, then commit fixes
9. A person merges with `scripts/merge.sh <PR>` at the terminal. Security-critical slices also need Ray's sign-off

Once per batch: `zsh tools/web-test-loop/loop.sh full`, `bash scripts/check-deps.sh`, `zsh tools/web-test-loop/prune.sh`. CI runs install, typecheck, test, mutate, deps check, build, Playwright and the production-build leak test. CI never needs real Clerk or Convex keys.

Must-have suites (ranked): payload-level identity masking; reveal grant scope (recruiter, company, job, candidate); immediate revocation (membership removal, job close, block, deletion, suspension, with no restore on unblock or reinstatement); forged role/session/approval fields ignored; production build cannot reach the stand-in; concurrent Interested clicks consume one quota unit; import-boundary and no-fetch rules fail when violated; egress cases; operator cannot read candidate tables; candidate self-access works while hiring is suspended and logs hold no name, email, LinkedIn or excerpt text.

Rev 8 additions (ranked): hiring-manager payloads never carry identity, source URLs or the portfolio link, even after a recruiter reveal; the 101st reveal of a day is refused and no purchase path exists; in single-company mode a second company can't be set up, and in multiple-company mode evidence stays locked until operator approval; no employer response links a candidate to an invite, source or referral link, and small counts stay hidden; employer-internal records (decision notes, comments, feedback, requests, settings) never reach a candidate payload; interview feedback refused before a reveal or for an unassigned member, and others' notes hidden until one's own is given; usability review and evidence check unreachable from any non-candidate path; the full spec 11.2 rev 8 list.

Rev 9 additions (ranked): every rating surface returns the evidence-by-requirement view while the audit pause is in force; no state sent to either judgment provider holds identity, a URL or a hidden term; writing style absent from every evidence, criteria and judgment state; locked agent rules and tools unchangeable by any API; operator payloads never carry evidence, excerpt text or a candidate's request wording; a held or hidden excerpt can't be approved or shown; nothing in `convex/authz` imports Clerk; no email leaves except through the outbox and egress, and a bounced or unsubscribed address is honoured.

## 7. Git and safety rules

- Work on a feature branch. Never commit to `main` without Ray's approval.
- First commit: the existing uncommitted `prototype/` changes and `docs/ats-integration-workflow.md` (after `node --test prototype/test.mjs` passes). Commit this handoff file too.
- Format: `type(scope): lowercase summary`. Types `feat`, `fix`, `docs`, `docs(spec)`. Scopes `core`, `web`, `convex`, `ci`, `prototype`. One slice per commit; review-driven fixes are separate `fix(...)` commits.
- Never commit `.env*` (only `.env.example`), `node_modules`, `.next`, `test-results`, `coverage`, `playwright-report` or generated files.
- Never without Ray's approval: push, deploy, `vercel`, `convex deploy`, creating real Clerk/Convex resources, enabling OAuth.
- The only merge path is `scripts/merge.sh <PR>`, run by a person at the terminal. No agent merges.
- **Stop and ask Ray when:** a counsel-blocked item (S6) is touched; a spec ambiguity would change a privacy or authorization rule; a new dependency is needed; a test needs a real third-party key; the reviewer agent's review is not CLEAN after three rounds.

## 8. Gaps the prototype does not yet show (design when reached)

Per-video channel link and contribution claim; candidate comment kept apart from scored claims; highlights, evidence-date timeline and the "what it does not show" section; custom-dimension (employer requirement) counsel review flow, once counsel decides (spec 8.5 C1); "No summary available" and the AI-written disclaimer; consent re-acceptance (including any consent change for the usability review and proof link, spec 8.5 C5-C6); appeal route; candidate-visible access log for evidence reads; the ATS handoff and Admin > Integrations (only when a real connector exists). Since rev 8 the prototype does show: weight errors with "Spread evenly", the requirement editor, invites and sources, job requests, hiring-manager views, compare, interview kit and feedback, Next step, company settings, results and the candidate extras. Since rev 9 it also shows: GitHub and GitLab, document upload with the masking hold, consent re-acceptance (policy versions), human review and correction routed to the employer, the operator's Agent and Judgment model pages, notifications and email, accounts and security, and the operator's support, reports and data-request fulfilment. Open-web suggestions are dropped, not a gap.

Prototype logic to replace with core calls: `neutralOrder`, `confidence`, `buildDimensionSet`/`normalizeWeights`, `evidenceSufficiency`/`groupBySufficiency`, `checkApprovalCapacity`, the receipt state functions, `selectValid`/`publishDecision`, `evidenceScore`, recency functions, `groupBySource`, `selectHighlights`, `decideReveal`/`decideEmployerRead`/`decideEligibility`, URL validators, `vetSummary`.

Rev 8 prototype logic to move into core as pure, tested rules (new core functions): person-wording check (`PERSON_RULES`, `personWording`, comment rules), requirement findings and bounds (`reqFindings`, `balancedWeights`, requirement keys), small-count suppression (`sources.js`), job-request state machine (`requisitions.js`), interview-feedback validation and the see-others-after-yours rule (`interviews.js`), compare ordering and limits (`manager.js`), explanation identity check (`identityIssue`), instance company mode (single or multiple), template composition with locked lines (`settings.js`), and the results arithmetic and time-saved estimate (`report.js`).

Rev 9 prototype logic to move into core or `packages/judgment` as pure, tested rules: `showRatings` with the states list and the audit pause (`data.js`, `requirements.js`); threshold bounds, `decideNoul` with operator thresholds and the evaluation-set target (`judgment.js`, already mirrored from `packages/judgment`); assistant prompt composition (locked rules, then instructions, then writing style for the job description assistant only), guardrail checks and the publish rule (tests pass plus a note) (`judgment.js`); trend eligibility (sourced, reviewed within the period, not retired); the masking hold on document text (`sources2.js`); notification derivation per role (`notify.js`); branding contrast check (`notify.js`); data-request due dates and extension (`accounts.js`); instance mode transitions (`instance.js`).

## 9. Reporting

After each slice: what changed, which commands you ran and their results, review status, and anything you stopped on. If a command failed, say so with the output.
