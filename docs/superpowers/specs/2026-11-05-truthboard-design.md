# Truthboard — Design Spec

Status: draft rev 9 (incorporates Codex reviews 1-5, the evidence-not-person revision made after clickable-prototype review, the owner decisions of 2026-12-13 that settle the prototype, and the rev 9 owner decisions of the same day). Working name "truthboard" (placeholder).
Date: 2026-11-05. Revised 2026-12-13 (rev 8, rev 9). Amended 2026-12-13: open in every U.S. state, AI ratings switched on state by state (2, 8.1, 8.1a, 8.5 C10, 13a).

**Rev 9 in one paragraph (2026-12-13).** Truthboard is open source only: Apache 2.0, the name and logo an
unregistered ™, no hosted service, pricing, billing or pilot; the project stores no data and the operator runs each
copy (2b). An instance runs as a single company (default) or multiple companies (14.1). Employer and operator
workspaces are desktop only, candidate pages are phone-friendly, and an employer mobile app is later (14.2). The
operator configures the AI in two places (14.3): the **Agent**, the assistants that write (job description assistant,
criteria assistant for rubric levels, evidence gathering and masking), each with locked rules in code plus editable,
versioned instructions, knowledge, tools, guardrails, model and tests; and the **Judgment model**, typed questions with
no free prompt, versioned question sets that publish only with the evaluation set at or above target, and guarded
thresholds. **Any model, provider, threshold or question-set change pauses AI ratings everywhere** until a new bias audit
is recorded, and notifies companies and affected candidates. TypeSafe System One (Jev, `jev-1.14.0`) is the default
judgment provider; Google Gemini Decision 1 is a second provider behind the same provider-neutral questions. The
company Writing style feeds only the job description assistant. Trend suggestions cite operator-managed sources with
review dates. "Is this you?" open-web finds are dropped (5). Changed accepted rubric levels re-evaluate candidates. AI
ratings by state come from an operator-managed list, still gated by the audit pause. The claims audit gave every promise
a screen: human review and accommodations go to the job's employer with operator oversight but no evidence,
"without AI ratings" can be requested from settings, an operator Support inbox, report actions, re-consent on policy
versions, data-request fulfilment and "Ask the company", emails from `[Operator sending domain]`, the invite email
always sent with unsubscribe, and routed agent access (14.4-14.6). Also built: document upload with a masking hold and
GitLab, the apply link in reveal notices, mute a company, the notification centre, email sender and reply-to, company
branding (invite page and emails only), system pages, operator home, help centre, getting-started checklist, the your-data
page, quick search, guided demo, self-host guide, About, What's new, email previews, human ratings, job templates, legal
pages split into "This project" and "Templates for operators", accounts and security, and the page enhancements
(14.7-14.8). The stack, build order for infrastructure and "Clerk last" are in 14.9. Earlier text that says otherwise
is superseded by section 14.

**Rev 8 in one paragraph.** The prototype (`prototype/`, with its rules encoded in `prototype/test.mjs`) is now the
settled design. Rev 8 writes its decisions into this spec: four locked core requirements plus up to four of the
employer's own (6a, 7.2); open-source only, with no pricing, pilot or billing, and a reveal safety limit (2b, revised 2026-12-13); employer invites, sources and
referrals (6c); the Admin, Recruiter, Hiring manager and Reviewer roles (6b); job requests (6d); hiring-manager
sharing, comments and compare (6e); the interview kit and feedback (6f); what happens after Interested (6g); company
settings (6h); the results report (6i); and candidate extras: authorship context, the evidence check, a
proof-of-work link, a faster first run and a private usability review (5a). Where a rev 8 decision touches a
counsel-gated obligation (8.1a, 8.2), the obligation stays and the conflict is recorded in 8.5. Unsettled points
are in 13a.

## 1. Purpose

A job board where candidates show **receipts** that they use AI well, and recruiters
screen against those receipts. It is a **truth layer** for screening: a person still
makes every hiring call, and each candidate's **evidence** is scored against the job with clear,
cited reasons, so a polished profile cannot hide thin evidence. The signal being
measured is **AI job readiness**, as shown by evidence.

### 1a. Principle: score the evidence, never the person

- The product rates the strength of approved evidence against each requirement of a job. It never
  rates, ranks or labels a person, and **it never orders candidates by any score**: lists are in a
  neutral order (below), and no combined score is shown to anyone. The word "fit" and any wording that says a person is qualified,
  unqualified, recommended or rejected is not used in product copy, summaries or exports.
- **Nobody is hidden or rejected by the system.** There is no score cutoff and no automatic
  rejection. A recruiter can open every candidate whose profile is visible for the job.
  Candidates are grouped only by whether there is enough usable evidence to judge them (7.2).
- A low score or a thin set of evidence is shown as exactly that, with its reasons. The product
  states plainly that this does not mean a person is unqualified, and a high score does not mean
  hire. The recruiter decides, and the decision is recorded by a person (6, step 6).
- **Neutral order.** Candidate lists are ordered by a deterministic pseudo-random function of a
  per-session seed and the candidate ids (`neutralOrder`): the same for the whole recruiter session,
  different across sessions, and never dependent on a score or any attribute of the person, so no
  one is favoured by position over time. There is no sort-by-score option, and none is added without
  a new spec revision and counsel sign-off.
- **Legal posture.** Scoring each requirement is still scored output, and a regulator may treat any
  score or classification that substantially assists a hiring decision as an automated employment
  decision tool even without ranking or automatic rejection. The product therefore treats scoring
  and evidence-sufficiency grouping as **covered** by the automated-decision obligations of every
  jurisdiction it serves (for example notice, bias audit, human review and accommodation routes, per
  8.1a) until counsel determines in writing that they are not. Removing ordering by score and any
  combined score from view keeps that exposure as small as the product allows; it does not remove it.

Non-goals (v1): pricing, plans, billing, a free pilot or taking payments (Truthboard is open-source software only, 2b), free-text messaging
between users (the fixed candidate updates of 6g are not messaging), a social feed, applicant tracking beyond
"interested" (the Next step panel, interview kit and feedback of 6f-6g keep no hiring stages; the ATS stays the
record), reading LinkedIn content, hosting video, any market outside the U.S.

## 2. Decisions made

| Topic | Decision |
|---|---|
| Jurisdiction | **U.S. only.** No support for, or design effort toward, any non-U.S. legal regime (see 8.1). |
| Evidence scope | Connected and uploaded sources and links the candidate supplies. (rev 9) The AI never searches the open web about a person; the earlier "suggest open-web finds" design is dropped (5, step 6). |
| Scoring | Fixed core dimensions + per-job weighting derived from the job description and company URL, within bounded weight policies. |
| Requirements (rev 8, 2026-12-13) | Every job has the four core requirements (AI tool depth, Shipped work, AI judgment, Recency), always present and locked: never renamed or removed; only their emphasis changes, 10%-50% each. A job may add up to four of the employer's own requirements, 5%-20% each and 30% together, each marked "not yet audited" until counsel decides how they are reviewed (6a, 8.5). Wording that describes the person instead of the work is blocked. |
| Filtering | **None.** No score cutoff and no automatic rejection (1a). Where AI ratings are on, candidates are grouped as "Enough evidence" or "Not enough evidence yet" by a per-job minimum number of usable receipts (default 2, range 1 to 4); both groups are always viewable with reasons. Where ratings are off there is no grouping (2, AI ratings). |
| Ordering | **Neutral.** Random order fixed per recruiter session (`neutralOrder`); no sort by any score and no combined score shown (1a). |
| Evidence set | A candidate chooses up to 12 approved receipts to be scored; the AI never chooses what to read. Receipts are grouped by source; several from one source count as one source (4b). |
| Evidence summaries | An AI-written, cited summary per receipt, per source and per candidate, validated before display (7.6). Highlights follow fixed rules, not a model's judgment (4b). |
| LinkedIn | Sign in via Clerk (LinkedIn OIDC). Candidate pastes profile URL (treated as **unverified**). No scraping, no AI reading of LinkedIn. Optional LinkedIn data-export upload as a normal source. Ownership-code check deferred. |
| Identity | **Limited identity masking** (not anonymity): name, photo, LinkedIn URL, channel link and source URLs are withheld until **Interested**; evidence shown before that is candidate-reviewed and redacted (see 6.4, 7.5). |
| Reveal | Recruiter clicking Interested reveals immediately (no per-reveal candidate consent), protected by recruiter/company eligibility rules, quotas, abuse detection and candidate block rules (see 6.5). **Decided:** the candidate consents to this during onboarding (see 5); no per-reveal approval. |
| Channel proof | v1 relies on recruiter confirmation at reveal; the pre-reveal badge says only "channel-linked", never "verified". Optional Google sign-in ownership proof is a later upgrade. **Decided** for v1. |
| Launch footprint | **Open in every U.S. state; AI ratings phased by state** (revised 2026-12-13, replacing the 2026-11-05 "refuse unsigned jurisdictions" rule). Every state can post jobs, invite, take candidates' work, show approved evidence, comment, compare, reveal, run interviews and see results. Only the **AI ratings** are switched on state by state, each after counsel's written sign-off for that state (8.1a). Unknown or conflicting location fails closed to ratings off, not to refusal. Texas is the only state with ratings on. |
| AI ratings (2026-12-13) | "AI ratings" means the 0-4 per-requirement scores, their confidence, the coverage meters, the "Enough evidence / Not enough evidence yet" grouping and anything derived from them: the review grid's score cells, Compare's score cells, the candidate's My scores, the evidence check's ratings, "N of M supported" counts and the AI-written candidate summary. Where a job's state has ratings off, recruiters see the approved evidence itself, organised by requirement (the cited excerpt and its citation, or "No approved evidence for this requirement yet"), in the neutral order, with no score or grouping and one plain line: "AI ratings aren't available for jobs in <state> yet. Read the evidence and decide." Turning a state on is a code change through the merge gate, referencing counsel's sign-off from `docs/compliance/` (the memo stays in the private legal folder). (rev 9) Superseded: the states with ratings on are an operator-managed list in the operator console, each change audited, still gated by the audit pause (14.3). Counsel must confirm that the evidence-only view falls outside the automated-decision rules (8.5 C10). |
| Pricing | **None. Revised 2026-12-13, see 2b.** Truthboard is free, open-source software under the Apache License 2.0. There is no hosted service, no pricing, no plan, no billing and no free pilot; the project stores no data, and whoever runs a copy operates it. Reveals are never sold. A quiet safety limit of 100 reveals per company per day remains as an abuse control. |
| Roles (rev 8) | Company roles: Admin, Recruiter, Hiring manager (job-scoped) and Reviewer (6b). Platform staff remain "operators". |
| Employer invites (rev 8) | One invite link per job; employers see totals only, never who responded; taking part is optional with another way to show skills; tagged source and referral links keep counts only, with small-count suppression (6c). |
| Interviews (rev 8) | Interview kit per job and per-requirement interview feedback after a reveal: no overall score, no hire button, employer-internal (6f). |
| Reference products (rev 8) | Frappe HR's hiring module was used as a reference for **ideas only, never code** (it is GPL-3.0). The backend stays Convex. |
| Build order (rev 8) | Prototype first. Real authentication goes live last, and live keys (Clerk, Convex production, Jev and any second judgment provider, email) are added at the end by the owner (14.9). There are no payments (2b). |
| Build | New repo on the Beamboard stack; `beamboard-v2` is a read-only reference, not a base. |
| Reviews | Codex reviews every slice and re-reviews after every fix, until clean; see 11. |

### 2b. Open-source only: no pricing, pilot or billing; the safety limit stays (decided 2026-12-13)

The owner decided on 2026-12-13 that Truthboard is **open-source software only** (Apache License 2.0). This replaces
the earlier rev 8 pricing, plan and free-pilot design.

- **No hosted service.** The Truthboard project runs no service and stores no data. Whoever runs a copy is its
  operator and is responsible for operating it lawfully; the legal pages are templates for that operator.
- **No pricing, plans or billing.** There is no pricing page, no plan or billing panel in Admin, no per-job price and
  no purchase history. The operator's employer terms carry a placeholder, "[Operator: fees, if any]".
- **No free pilot.** There is no pilot sign-up, pilot checklist, pilot limits or Pilot requests queue. Companies use
  the normal setup: create the company, verify the domain by DNS TXT, submit for review, and an operator approves
  (6, 6.5).
- **Candidates never pay.** No candidate feature is paid.
- **Reveals are not a product.** Masking is a privacy default: there are no reveal packs, no top-ups and no reveal
  upsell anywhere (Admin, review). Nothing changes what anyone sees: no paid placement, no ranking, no boosted
  candidates.
- **Safety limit (kept).** A quiet limit of **100 reveals per company per day** (`REVEAL_SAFETY_LIMIT`) protects
  candidates from scraping and mass reveals (6.5). It is an abuse control, not billing: it is never sold or raised,
  the review page says nothing about it until it is reached, and the 101st reveal of the day is refused with a
  notice. It is checked and incremented in the same transaction as the grant (9). It applies to every company.
- **For employers page.** `#/employers` is a product overview with no prices and no pilot. Its primary call to action
  is "Set up your company" (the full company setup). It says Truthboard is free, open-source software under the
  Apache License 2.0 and links to the License page. It makes no compliance guarantees, says any illustrative payoff
  is not a result, and uses no ranking, fit or qualified wording.

Earlier rev 8 references to a pilot, a plan or billing elsewhere in this spec are superseded by this section.

## 3. Stack

Next.js (App Router), Convex, Clerk, Vercel AI SDK via the AI Gateway, Vercel hosting.
Before writing code, read the installed Next.js docs in `node_modules/next/dist/docs/`
(the Beamboard AGENTS.md warns of breaking changes in this version line).
Reuse from Beamboard by copying selectively: Clerk/Convex auth wiring, file-asset
handling, MCP server structure. Nothing else.
Frappe HR (GPL-3.0) informed the concepts of job requisitions, applicant sources, employee referrals, interview
rounds and interview feedback (rev 8). **No Frappe code, schema or text is copied**, and the backend stays Convex.

## 4. Data model

All reads of candidate data go through one server-side authorization layer (see 6.5);
no feature reads candidate tables directly.

- **Candidate**: Clerk user id, bio, LinkedIn URL (unverified), portfolio link (optional, https only; rev 8),
  visibility setting, notification settings, blocked-company list, publication-rights attestation (see 5).
  Name/photo come from sign-in and are **identity fields**. The LinkedIn URL and the **portfolio link are identity
  fields** too: the portfolio link is public on the candidate's own profile, but recruiters see it only after
  Interested, like LinkedIn (7.5).
- **Source**: candidate-owned input. Types: video-link, github/gitlab account, link,
  document, linkedin-export. **No video file uploads**. State machine:
  `pending -> ingested | failed | unreadable`; `ingested -> stale` (link changed/lost)
  `-> removed` (candidate deletion). Source URLs are identity-restricted.
- **Excerpt**: immutable extracted text/quote from a Source snapshot, with exact
  location (video timestamp, file path, paragraph), the snapshot hash it came from, and an
  **evidence date** (contract below).
- **Evidence date contract**: recency uses the date the underlying **work** was done, not when
  an artifact was published or edited. Each Excerpt stores every known date candidate with its
  provenance and label: source-reported work dates (commit/author date, document-stated period),
  source publication/edit dates (video host publish date, file modified date; these are an
  *upper bound*: the work cannot be newer than its publication), and candidate-stated work dates
  (labelled self-reported). The effective work date is the **earliest** of the non-rejected
  candidates, so re-upload, re-publication or editing never resets age, and an earlier
  candidate-stated work date may conservatively lower freshness even when a recent publication
  date exists. A candidate-stated date later than a source upper bound is rejected. Missing date:
  treated as the oldest recency band and flagged to the candidate. Future dates are rejected.
  Conflicts and their resolution are preserved for audit.
- **Receipt dating by support mode**: validation assigns each Receipt a `support_mode`.
  `independent` (any one supporting Excerpt suffices): date is the latest effective work date
  among the independently sufficient Excerpts. `joint` (the claim needs several Excerpts
  together, e.g. an implementation plus a separate outcome): date is the **oldest** effective
  work date among the necessary Excerpts, with a missing date among them counting as the oldest
  band. Any date or support-mode change is a Receipt version change and
  invalidates dependent Evaluations.
- **Receipt**: a claim built on one or more Excerpts. Contains: `claim` (AI-proposed),
  `candidate_comment` (candidate's own words, labelled as such, never scored as evidence),
  and `check` (result of server-side citation validation: every cited Excerpt exists and
  supports the claim text). State machine:
  `suggested -> approved | rejected`; a substantive edit to `claim` creates a **new
  version** in `suggested` that must re-pass citation validation and be re-approved.
  `approved -> withdrawn` (candidate) or `-> invalidated` (source removed/stale/failed
  recheck). Only `approved` Receipts are scored or shown.
- **Company**: name, website URL, domain-verification status, members with roles (6b) and
  status (active/invited/removed), per-member job access, reveal quota, abuse flags and company settings (6h). There is
  no plan or billing record (2b).
- **Job**: company, title, description, location (U.S. locations only), extra context,
  clarity-check findings and resolutions, **requirements** (the four core plus up to four of the employer's own,
  each with a name, a one-line "what evidence shows this" and an emphasis weight; 6a, 7.2), minimum usable receipts
  (integer 1 to 4, default from company settings, else 2; see 7.2), status (`draft | published | closed`, with
  close reason `filled | other`), the job request it came from (if any, 6d), and its interview kit (6f); edits
  create a new **job version**. Editing a published job changes only the draft: review, the invite page and every
  candidate view read the published version until the recruiter updates the job.
- **Evaluation**: candidate x job version. Stores: per-dimension score, `no_evidence` flags,
  cited Receipt ids and versions, explanation, rubric and weights used, model id and
  config, prompt version, hashes of the exact inputs scored, timestamp, and status
  (`pending | complete | error | stale | superseded`) and a `valid_until` timestamp. Pending/error/stale
  are never shown as scores. A worker publishes a result only via compare-and-set against the
  current input hash and deletion generation (see 8.3). A mismatch caused by **deletion or
  tombstone discards all content**; a non-deletion supersession keeps only metadata and is
  `superseded`. Each evaluation request has a monotonic **request generation** per
  (candidate, job version).
  **One validity predicate** governs publication and reads of scores (it never affects list order, which is set only by the neutral order of 1a): an Evaluation is
  *valid* only if (a) it is the highest-generation `complete` result, (b) its approved-input-set
  hash (the full set of approved Receipt versions, not only the cited ones) equals the present
  set, (c) its job version, rubric version, prompt version and model configuration equal the
  effective ones, and (d) `valid_until` is null or `now < valid_until`, where `valid_until` is the earliest
  upcoming recency band boundary across the **entire approved input set** (7.2). If that set has
  no future boundary (every date already in the oldest band, dates missing, or no approved
  Receipts at all, which yields a complete `no_evidence` Evaluation), `valid_until` is null,
  meaning time alone never invalidates it; conditions (a)-(c) stay mandatory. A result that fails any condition is
  unavailable **immediately**, independent of whether the scheduler has run; the recruiter sees
  "being re-evaluated" until a valid result completes, and candidates in that state are never
  shown a score on the old value. Adding, removing, withdrawing or editing any approved
  Receipt changes the hash and invalidates prior Evaluations.
  Reads select only a valid `complete` Evaluation. Withdrawal, invalidation or source change marks dependent Evaluations `stale` atomically.
- **Interest / RevealGrant**: one atomic record per (recruiter, company, candidate, job):
  actor, timestamp, scope (this recruiter's company only, for this job), state
  (`active | revoked`). Revoked automatically when the recruiter is removed from the
  company, the candidate blocks the company, or the candidate deletes their account.
- **AccessLog**: every reveal, every identity-restricted read, and every document
  access, readable by the candidate. Reads of non-identity evidence are logged per
  session summary. Events are written in the same transaction as the action.
- **Outbox**: durable queue for notifications and external calls (idempotent, see 9).

Only `approved` Receipts are ever scored or shown to recruiters.

**Rev 8 entities** (behaviour in the sections cited; every one is read and written only through the authorization
layer, 6.6):

- **Explanation** (candidate, per sample, 5a): the optional "Explain this work" note, versioned, approved by the
  candidate, never scored.
- **AuthorshipSignal** (candidate, per repository sample, 5a): `most | some | none` of the commits read come from
  the candidate's connected GitHub account; only `most` and `some` can be shared, and only after candidate approval;
  no account name or repository link appears in any employer view.
- **ProofLink** (candidate, 5a): code, mode `masked | named`, on/off, open count and last-opened time.
- **UsabilityReview** (candidate, 5a): portfolio URL key, captured pages, one finding per heuristic, created time.
- **InviteLink / SourceTally** (job, 6c): the plain invite link, tagged source links and referral links; per link
  only tallies (`opened`, `started`, `shared`), never a list of people.
- **CandidateInvite** (candidate x job, 6c): whether the candidate shared their approved samples with the job and
  through which link code (used only to move that link's tally; no employer view reads it).
- **JobRequest** (company, 6d): title, reason, headcount, target start, location, pay range, suggested own
  requirements, state, author, history, created job.
- **Share** (company x job x candidate x hiring manager, 6e): a pointer to a masked candidate for one job, never a
  copy of identity.
- **Comment** (company x job x candidate, 6e): author, optional requirement, text; employer-internal.
- **RevealAsk** (6e): a hiring manager's ask to the sharing recruiter to talk to the person; reveals nothing.
- **CompareList** (per viewer and job, 6e): up to 3 picked candidates plus short self-made lists.
- **InterviewRound** (job, 6f) and **InterviewFeedback** (round x interviewer x candidate x reveal, 6f).
- **Decision** (6, step 6) and **CandidateUpdate** (6g): the update is a fixed code sent only on the recruiter's
  Send, separate from the decision.
- **RevealOk** (6h): a waiting second-OK request for a reveal.
- **CompanySettings** (6h): job-request approver, second OK on or off, template subject and intro, defaults
  (minimum samples, time zone).
- **ReportTimes** (job, 6i): published time and first-invite time; profile reads counted once per job.

### 4a. Video links

- Candidates add links to videos on allowlisted reputable platforms (initially
  YouTube and Vimeo; others added deliberately). Non-allowlisted hosts are rejected.
- All fetching follows the single egress rules in 11.3.
- Video must be accessible to us (public or unlisted). Private videos yield `unreadable`
  with a clear message, never a silent zero.
- **Ingestion is prototyped before committing to it** (spike, build step 0): confirm
  for both hosts what we may fetch (captions/transcript, video-capable model access),
  and define modality-specific evidence: transcript-only measures what was said;
  audiovisual analysis measures what was shown. Each Receipt records which modality it used.
- Explicit failure states: no captions, unsupported language, changed content, provider
  outage, over-length video (cap), rate limiting. Each maps to a candidate-visible message.
- **Snapshot**: at analysis time we store transcript/analysis text, title, publish date,
  capture timestamp, and a content hash computed over the exact analyzed artifact
  (the transcript text plus the model-input metadata, stated in the snapshot record). Audiovisual
  analysis is enabled only if the spike shows we can record artifact-bound hashes of the exact
  media analyzed, a segment/time mapping from each Excerpt back to it, and a defined retention
  policy (deleted or archived per 8.3). Otherwise scoring uses transcript-only evidence.
  Channel name/URL are stored in a separate identity-restricted field, never in the
  evidence snapshot shown pre-reveal.
- **Channel link anchors authorship.** A candidate who adds video receipts must link the
  channel they publish on. Each video must belong to it (video channel id == linked
  channel id, checked server-side). The channel link is an identity field.
  Before reveal the recruiter sees only a "channel-linked" indicator. This is
  **publisher-linkage**, not proof the candidate owns the channel or authored the content;
  the UI and copy must say so. At reveal the channel appears beside sign-in name/photo
  and the LinkedIn link for the recruiter to confirm. Candidates add a **contribution
  claim** per video ("what I did in this") which is shown as the candidate's words.
- **Pre-reveal redaction**: video content can identify a person (face, voice, spoken name,
  branding). Before a Receipt can be shown pre-reveal, the candidate previews exactly
  what the recruiter will see (transcript excerpts and AI summary, not the raw video or
  link) and confirms it. Raw video links stay behind reveal.
- Link rot/changes: periodic re-check; a Receipt whose video went private, was deleted
  or changed materially becomes `invalidated` pending candidate action, and dependent
  Evaluations are invalidated immediately (see 8.3).
- Cost: no video storage or transcoding; model usage is capped (see 11.4).

### 4b. Evidence set, source groups and summaries

A candidate with a year of content cannot be read, judged or shown in full, so what is scored
and what is highlighted follow fixed, visible rules.

- **The candidate chooses; the AI does not.** At most **12** receipts can be `approved` at a
  time (`MAX_APPROVED_RECEIPTS`). Approving a 13th is refused with "withdraw one first"; the
  count is checked in the same transaction as the approval. Every approved receipt is read the
  same way for every candidate, so there is no hidden step where a model decides what to look at.
- **Source groups.** Receipts are grouped by their underlying source (a channel, a repository,
  a site). Several receipts from one source count as **one source** for the confidence rule (7.2):
  they show sustained work, not independent confirmation.
- **Per-receipt summary.** One sentence per receipt, naming which dimensions it supports, generated
  when the receipt version is approved and stored with that version. It is validated under 7.6.
  Scoring a job reuses stored summaries, so a year of content is not re-read for every job.
- **Source summary.** A short description of the pattern across a source's receipts (for example
  "4 videos over 6 months, all on support automation; later ones add a test set"), built from the
  per-receipt summaries and recomputed when any receipt in the source changes.
- **Highlights are chosen by rule.** A receipt is highlighted only if it (a) is the cited basis of a
  score, (b) weakens or contradicts a score, or (c) is the newest receipt of a source that has at
  least two dated receipts. Each highlight states which reason applies. All other receipts are
  listed, collapsed. **Counter-evidence is never omitted:** a receipt that weakens a score must
  appear in the candidate summary's "what it does not show" section.
- **Coverage and time.** Every candidate view states how many receipts were scored from how many
  sources, and shows a timeline of the evidence dates (4).
- **Evidence sufficiency.** A job's minimum usable receipts (1 to 4, default 2) decides only which
  list a candidate appears in (7.2); it never hides a candidate.

## 5. Candidate flow

1. Sign in with LinkedIn (Clerk). Write bio, paste LinkedIn URL.
2. **Onboarding consent (required before any profile is visible)**: the candidate is shown,
   in plain language, and must affirmatively accept: (a) the AI scores their approved
   receipts (the evidence, not the person) and writes a summary of that evidence; (b) recruiters and their agents see masked evidence, and when a recruiter
   clicks Interested their name, photo, LinkedIn URL and channel are revealed to that
   recruiter for that job and the candidate is notified; (c) they can block a company,
   withdraw approvals, or delete their account at any time, and that ends future reveals.
   The consent text is versioned; acceptance (version, timestamp) is stored; a material
   change to the text requires re-acceptance before the profile stays visible.
   Consent is not pre-checked and is separate from the terms of service.
3. Attest to publication rights: that submitted material is theirs to share and contains
   no employer secrets, client data or other people's personal information.
4. Add sources: paste video links (with channel), connect GitHub/GitLab, paste other
   links, upload documents. **Built (2026-12-13):** document upload (excerpts approved one by one, masking hold on document
   text) and GitLab connect beside GitHub; both follow the operator's Agent source switches.
5. AI proposes Receipts from each Source; candidate previews the recruiter-facing (redacted)
   view, then approves, edits (creating a new version), or rejects each. The candidate
   chooses which receipts count, up to 12, and sees how many approvals remain (4b).
6. ~~AI may suggest open-web finds ("is this you?")~~ **Dropped (owner, 2026-12-13):** the agent never searches
   the open web about a person. Candidates add any link they want counted.
7. Candidate sees their own scores, receipts and AccessLog at any time, can block companies,
   withdraw any approval, and request a human review or correction of any Evaluation.
8. On recruiter interest, candidate is notified with company and job. **Built (2026-12-13):** the reveal notice
   carries the job's optional apply link, or says the company will contact them.
9. (rev 8) **Your applications.** The candidate's Activity shows one status per company and job: **Viewed** (a
   person at the company, recruiter or hiring manager, opened their masked evidence for that job; logged once per
   job, saying nothing about who), **Revealed**, the latest **update** if one was sent (6g), and **Access ended**
   (job closed, block, or revocation). Employer-side activity (company, team, job, requests, shares, comments,
   feedback, settings) never appears in a candidate's feed.
10. (rev 8) **Invites.** A candidate who arrives through an employer's invite link (6c) can share their approved
   samples with that job, and stop sharing at any time. Sharing needs at least one approved sample and confirmed
   sharing choices.

### 5a. Candidate extras (decided 2026-12-13, rev 8)

Value for candidates before any employer asks, and context that answers "did this person do this work?".

- **"Explain this work" note.** Optional, per sample, up to 600 characters: what the candidate did and decided. It is
  shown to recruiters (Evidence tab) only after the candidate approves it, and only alongside an approved sample. It
  is the candidate's own words, labelled as such, **never scored**, and saving it never triggers re-evaluation. Because
  recruiters read it before Interested, notes containing links, email addresses, handles or the candidate's own name
  are refused (the candidate writes "[hidden]"). A reveal snapshot keeps the note as shown at the time.
- **GitHub authorship signal.** For repository samples, after the candidate connects GitHub, Truthboard states
  whether most, some or none of the commits read come from the connected account. **It is a signal, not proof**, and
  every view says so ("Commits can be shared, squashed or rewritten"). It is shared only if the candidate approves
  it, only `most` or `some`, carries no account name or repository link, is never scored, and is never called
  "verified". GitHub connection needs OAuth and so waits until real auth goes live (L0).
- **Interview questions per sample.** Recruiters get a "Questions to ask" tab with 2-3 questions per excerpt (with
  Copy all) that probe the work, never the person, and carry no identity. They are generated from the approved,
  redacted excerpt and are recruiter-facing text, so they fall under 7.5(b) and are vetted like summary lines (7.6).
  **They are never shown to candidates**; the invite page offers only a general preparation note.
- **Evidence check** (`#/candidate/check`). The candidate checks their approved evidence against **sample roles**
  (and against the published requirements of a job that invited them). It rates each requirement separately with its
  confidence, shows a gap as a gap, gives one "what would strengthen this" tip per requirement, and has no combined
  score. It is **private**: it reads approved evidence only when the candidate's assessment consent is on, shares
  nothing and logs nothing for employers. It reuses the truth layer (7) and its validity rules.
- **Proof-of-work link.** A public page the candidate can paste into any application. It shows **approved excerpts
  only** and changes when they do (a withdrawn sample drops off). Two modes: **identity hidden** (no name, profile
  link, source name or source URL; names in excerpts render as bars) or **shows your name** (adds name, LinkedIn link
  and source links). It needs at least one approved sample, can be turned off at any time (the page becomes
  inactive), and a new link never revives an old address. It counts opens (the owner's own preview does not count)
  and shows last-opened time. It carries no score and no ranking.
- **Faster first run.** A new candidate pastes one link and gets two proposed excerpts to review straight away;
  approval reaches the preview. Titles come from the repository or page name only, never a username or personal
  domain, so a hidden-identity view cannot leak them.
- **Usability review** (private coaching, not evidence). For people who design or build interfaces. The candidate
  supplies **nothing beyond the portfolio link on their profile** (an https URL). Truthboard visits the site in a
  sandboxed browser through the egress service (11.3), finds 3 to 8 pages (Home, Work, case studies, About, Contact
  and similar), captures each, and reviews them against **Nielsen Norman Group's 10 usability heuristics**. Each
  heuristic gets one status: Works well, Worth a look, Problem, or "Couldn't tell from these pages". Worth a look and
  Problem carry Nielsen's 0-4 severity, the page they are about, what was seen and one suggestion; every non-gap
  finding cites a captured page. "Couldn't tell" is a **gap**, with no severity, page or human-review button, and says
  what the site does not show. There is **no overall score, grade, percentage or count**. Findings describe the pages,
  never the person. Worth a look and Problem findings can be sent to a human review through the candidate request
  flow. Reviews are kept per portfolio URL (a changed link leaves earlier reviews under the old URL); reviews of the
  same site compare before and after per heuristic; any review can be deleted, with Undo. **Results are seen only by
  the candidate**: never shared, never logged for employers, never part of any assessment, never in any recruiter,
  hiring-manager, compare or results view. The reviews and the portfolio link are in the data export. Without a link
  the section offers "Add portfolio link". Judgments follow the Jev rules (judgments in Jev, decisions in code); see
  13a for the open points.

## 6. Recruiter flow

1. Sign in with Clerk (work email or Google).
2. Create/join a company. A company is **domain-verified** by proving domain control
   (DNS TXT record or well-known file). Unverified companies may draft jobs but cannot
   publish or reveal; verification is required for both. Domain control shows control of
   a domain, not that the company is a legitimate employer; see 6.5 for abuse controls.
   (The rev 8 free-pilot exception, which confirmed a work-email domain instead of DNS, was removed on 2026-12-13;
   see 2b. Every company verifies by DNS.)
3. Post a job (U.S. location required), from scratch or from an approved job request (6d). The job starts with the
   four core requirements; the recruiter sets their emphasis and may add up to four of the company's own (6a, 7.2).
   Suggestions for own requirements come from keyword rules on the description plus a small library; nothing is added
   until the recruiter chooses Add. The AI reads the description and company URL and drafts a weighting profile; the
   recruiter reviews and edits it in plain language and sets the job's minimum usable receipts. Weights outside the
   bounds of 7.2 or not summing to 100% show an error beside the weight, can be scaled by a one-click action ("Spread
   evenly"), and block publishing until valid.
4. Read the evidence for the job, with identity masked: no name, photo, LinkedIn link,
   channel, or source URLs. Two lists: **Enough evidence** and **Not enough evidence yet** (with
   the reason), each in the neutral order of 1a. Both are always openable. A grid headed by the
   job's requirements and their weights shows each candidate's dots and confidence per
   requirement, with no combined number. Each candidate opens to an **evidence summary** (7.6), the
   score for each requirement with a "show the evidence" view (the quote, its citation, and what would
   raise the score), and the evidence by source with highlights and a timeline (4b). Evidence
   shown is the candidate-reviewed, redacted view (4a).
5. **Interested** is confirmed first and is irreversible. In one transaction it: creates
   the RevealGrant, writes the AccessLog entry, and enqueues the candidate notification.
   Then the identity fields are returned and the LinkedIn profile opens in a new window.
6. **Record the decision.** After a reveal the recruiter records Contact, Hold or Not moving
   forward. Not moving forward requires a written reason. The record carries the recruiter's name
   and time and goes to the company's audit log. The system never records or infers a decision.
   The decision and its note are employer-internal and never reach the candidate (6g).
7. (rev 8) **After Interested** the candidate detail shows the Next step panel (6g), and, where the job has an
   interview kit, the Interviews tab (6f). Recruiters can also share a candidate with a hiring manager (6e), comment,
   and add the candidate to Compare (6e).
8. (rev 8) **Close the job** when hiring ends, choosing why: the role was filled, or closed for another reason (6g).

### 6.5 Reveal authorization and abuse controls

- **Employer eligibility review (before a company's first reveal)**: domain verification is
  necessary but not sufficient. A new company is `unreviewed` and cannot reveal identity
  until an operator reviews it (business existence/registration check, domain age and
  email-domain consistency, at least one real published job, no abuse flags). Outcomes:
  `approved | rejected | needs-info`. New approved companies also start on a low reveal
  quota that ramps with good standing.

- **Eligibility to reveal**: company domain-verified, recruiter an active member with a
  role that allows it, job published and open, candidate visible and not blocking the
  company. Checked on every identity-restricted read, signed-URL issuance, subscription
  and MCP call, not only at click time.
- **Scope of a grant**: one recruiter, one company, one job. Other members of the company
  do not inherit it. It ends on membership removal, job closure, candidate block, or
  candidate account deletion; identity-restricted fields are then no longer served.
- **Quotas and detection** (in addition to the review above): per-recruiter and per-company daily reveal caps, rate limits,
  alerts on reveal-heavy/low-engagement patterns, new-company ramp-up limits, ability to
  suspend a company. Reveals by suspended companies are revoked.
  **Rev 8:** the per-company daily cap is the **safety limit of 100 reveals per company per day** (2b). It is an abuse
  control, never sold, the same for every company, and not shown until reached. Whether the
  operator-set quota (provisional bounds 0-50), the new-company ramp and per-recruiter caps remain as tighter limits
  under that ceiling is open (13a); until decided, the effective limit is the lowest that applies.
- **Who can reveal (rev 8):** Admins and Recruiters on the job (6b). Hiring managers and Reviewers never reveal. A
  reveal always belongs to the one person who chose Interested, for one job.
- **Second OK (rev 8, optional, off by default; 6h):** when an Admin turns it on (it needs at least two people who can
  reveal), Interested creates a waiting **RevealOk** instead of a grant. Nothing is revealed, counted or announced to
  the candidate while it waits. A different Admin or Recruiter on the job approves or declines it; the asker can
  cancel it. On approval the normal reveal runs at that moment, with every check (company, job, candidate, eligibility,
  safety limit) applied then, and the grant still belongs to the person who asked. A second OK only ever adds a check.
- **Reveal side effects**: transactional (see 9). A double click or retry is a no-op.

### 6.6 Read matrix for masked data

One authorization layer decides every read and is **operation-specific**. The rules below govern
**employer-side** reads; for a row, all of its conditions must hold:
| Data | Who may read |
|---|---|
| Masked candidate list, receipts (redacted view), evaluations for a job | Active member of an `approved` company, with a role that allows candidate review, for a **published, open** job of that company; candidate visible and not blocking the company |
| Same, unpublished/draft job | Nobody (candidates are not evaluated against unpublished jobs; drafts show no candidate data) |
| Unreviewed, rejected or suspended company | No candidate data at all |
| Identity fields and source URLs | Only under an active RevealGrant (6.5) |
| Raw documents and raw artifacts | Only under an active RevealGrant **and** the candidate's explicit approval of that exact artifact version and its disclosure scope; a RevealGrant alone never unlocks them |
| Candidate's own data | The candidate only |
| Operators | Only through audited, least-privilege admin tools; every access logged |
| (rev 8) Masked candidate shared with a hiring manager | A Hiring manager who is an active member assigned to that job, for a candidate an Admin or Recruiter shared with them for that published, open job; all the first-row conditions also hold. **Always masked**: never identity, source URLs, portfolio link or raw artifacts, even when the sharing recruiter has revealed the person |
| (rev 8) Reviewer | No candidate data (the S3 `viewer` rule) until 13a decides otherwise |
| (rev 8) Comments and interview feedback on a candidate | Members on the job who may see that candidate (Admins and Recruiters for the job's list; Hiring managers only for candidates shared with them). Interview feedback additionally needs an active RevealGrant on the job and an assigned round (6f). Never the candidate |
| (rev 8) Job requests, company settings, results report | Employer-only metadata: see 6b. Contains no candidate rows |
| (rev 8) Invite, source and referral tallies | Counts only, with small-count suppression (6c). No row-level link between a candidate and a link is ever returned to an employer |
| (rev 8) Proof-of-work link page | Public while on: approved excerpts only, in the candidate's chosen mode (5a) |
| (rev 8) Usability review, evidence check | The candidate only. No employer, hiring manager, operator or agent path |

Every employer-side read re-checks membership status, company status, job status, candidate
visibility and blocks, **and a versioned compliance eligibility decision** (8.1a) for the
candidate/job pair (rev 8: plus, for a hiring manager, job assignment and an active Share). **Candidate self-access** (view, correct, accommodation and human-review
requests, export, consent changes, blocking, deletion) uses separate authenticated paths that
require only the candidate's own identity: they are not blocked by visibility settings, missing
job pairs, unresolved jurisdiction or a hiring-activity suspension. Compliance/archive access is
a third, separately authorized, audited path. A suspension of hiring activity never disables
candidate rights paths.

### 6a. Job description clarity check

Before a job is published, the AI audits the description and the recruiter resolves
the findings, so the weighting profile rests on what the company actually needs.

- Finds: contradictions (e.g. "entry level" + "10 years experience"), vague or
  generic requirements, must-have vs nice-to-have confusion, missing success criteria,
  unrealistic skill stacks, years-of-experience demands for new fields, hype wording, a missing
  pay range (several states and cities require one; counsel confirms per jurisdiction), no statement
  of what proof helps candidates, and biased or exclusionary wording.
- **Must-fix versus suggestion.** Wording that signals a preference for a protected characteristic
  (for example an age preference such as "young and energetic" or "digital native") is a
  **must-fix that blocks publishing**. So is any disclosure a posting must contain in the job's
  jurisdiction under the compliance register (8.1a), for example a pay range where one is required.
  Every other finding is a suggestion the recruiter may decline.
- Asks targeted clarifying questions instead of silently rewriting.
- Proposes a cleaned-up description as a **suggestion**; the recruiter accepts, edits
  or rejects each change. Nothing publishes without the recruiter's approval.
- Stores findings and resolutions with the job version.
- Success measure (instrument, do not assume): fewer irrelevant applications and
  fewer recruiter-candidate clarification cycles per job.
- Job descriptions and company pages are **untrusted input** to the weighting step
  (see 7.4).

Company-level assessment: reweight by default; custom dimensions behind guardrails.
- **Rev 8 (decided 2026-12-13): the four core requirements are on every job and locked.** AI tool depth, Shipped
  work, AI judgment and Recency are always present, in that order first, and cannot be renamed, re-described or
  removed; the recruiter sets only their emphasis (10%-50% each). On top, a job may carry **up to four of the
  employer's own requirements** ("custom dimensions" below), 5%-20% each and at most 30% together. Each own
  requirement needs a short name, a one-line "what evidence shows this", and a name distinct from the others. It is
  labelled **"Your requirement · not yet audited"** on the job editor, review and the candidate's preview until counsel
  decides how employer requirements are reviewed; core ones carry no such label. Publishing is blocked when a core
  requirement is missing, there are more than four own requirements, own requirements exceed 30%, a name or
  description is missing, names repeat, or any wording **describes the person instead of the work** (age, "culture
  fit", personality, appearance, protected or personal characteristics). The same rules apply to job requests (6d).
  A new or reworded requirement shows **"Not assessed yet"** for every candidate (a gap, never a low score and never
  "No evidence") until evidence is assessed against it; assessments are keyed to the requirement's wording, so a
  rating never sticks to new wording.
- **Conflict with the reviewer gate below (recorded in 8.5).** The rev 8 decision lets an own requirement be used,
  labelled "not yet audited", after only the deterministic person-wording check. The obligation below (an accountable
  human reviewer approves every custom or ambiguous dimension before use) and the bias-audit duty (8.2) are **not
  removed**: until counsel decides, they remain launch-gate obligations, and in any live jurisdiction the runtime
  compliance gate (8.1a) treats a job with an unreviewed own requirement as not signed off.
- A company reweights the fixed core within bounded policies: every core dimension keeps a
  minimum weight, and no single dimension may dominate beyond a stated cap.
- A company may add its own dimension only with a written definition and a required
  evidence type. The AI *advises* a classification of each custom dimension, and **a designated accountable human reviewer (compliance role, with counsel guidance) approves every custom or ambiguous dimension before it can be used**; the AI's "ok" never self-authorizes. Classes: **prohibited** (directly names
  or clearly proxies a protected characteristic: blocked, cannot be saved), **ambiguous**
  (needs a written job-relatedness rationale plus review before use), or **ok**.
  There is no acknowledge-and-proceed path for prohibited criteria.
- Custom dimensions are labelled company-defined and are not compared across companies.
- Outcome testing covers the whole funnel, not just score distributions: scores, evidence-sufficiency grouping, list position (from the neutral order), recruiter Interested/reveal rates and recorded decisions, using counsel-approved methodology (see 8.2). An accommodation/appeal route is required.

### 6b. Roles and permissions (decided 2026-12-13, rev 8)

Company roles (on memberships): **Admin**, **Recruiter**, **Hiring manager** and **Reviewer**. Platform staff are
**operators** (6.5) and are not company members. Every right below is enforced by the authorization layer (6.6), and
the read-only matrix in company settings (6h) is generated from, and tested against, the same rules.

| Right | Admin | Recruiter | Hiring manager | Reviewer |
|---|---|---|---|---|
| Read masked evidence | Yes | Yes | Only candidates shared with them, always masked | No (13a) |
| Reveal identity (Interested) | Yes | Yes | No; can ask the sharing recruiter | No |
| Share with a hiring manager | Yes | Yes | No | No |
| Comment on evidence, use Compare | Yes | Yes | Shared candidates only | No |
| Give interview feedback | If assigned to a round | If assigned to a round | If assigned to a round (masked view) | No |
| Write job requests | No (13a) | No (13a) | Yes | No |
| Approve job requests | Yes (or only the named approver, 6h) | No | Never their own, never at all | No |
| Manage jobs, see results | Yes | Yes | No | No |
| Manage company settings, team, plan | Yes | No | No | No |

- **Hiring managers are job-scoped**: they act only on the jobs they are assigned to. A hiring manager sees only
  candidates an Admin or Recruiter shared with them, always masked ("Candidate #id"), even after the sharing recruiter
  revealed the person, because a reveal belongs to one recruiter and one job. They comment, compare and give interview
  feedback. They cannot reveal; they can ask the recruiter who shared the candidate to talk to the person, and that
  recruiter decides with their own reveal.
- **Job requests** are approved by an active Admin, or, when company settings name one, only by that named Admin. If
  the named Admin leaves or changes role, any active Admin can approve.
- Team invitations are domain-bound to the company's verified domain, carry a role and job access, and can be
  accepted or cancelled. Free-email recruiters cannot create or join a company (handoff 4).

### 6c. Employer invites, sources and referrals (decided 2026-12-13, rev 8)

An employer can invite its own applicants to show their work for one job, so a paying employer has willing
candidates on day one.

- **One invite link per job.** It works only for a published, open job at an approved company. The plain link is the one for the
  ATS auto-reply. A closed job or unknown link opens nothing.
- **Totals only.** The employer already knows who it invited, so it sees **totals**, never who responded: there is no
  per-person tracking and no list of responders anywhere (invite dialog, results, exports). Candidates who share join
  the normal review list for that job in the neutral order, identity masked until Interested (but see 13a on the
  "Invited" badge).
- **Counting.** **"Opened"** counts a visit to the invite page (once per link per browser); **"started"** counts
  pressing start; **"shared"** counts candidates currently sharing. The employer's own preview does not count.
- **Optional, with another way.** The invite page and message say plainly that taking part is optional, the
  application continues either way, and the applicant can reply to ask for **another way to show their skills**.
  These lines are locked in the template (6h). The invite page has a general preparation note but never the actual
  interview questions.
- **Sources.** A recruiter can add tagged links per job (job board posting, careers page, event) next to the ATS
  link. Every tagged link opens the same invite for the same job and keeps **only a tally** (opened, started,
  shared). A link that has been used cannot be removed.
- **Referrals.** Each team member can create one personal referral link per job and send it themselves; Truthboard
  sends nothing. A referrer sees their own counts only once at least 3 people opened the link, and its shared count
  only once at least 3 started. A candidate sees who referred them only if **the referrer opted in** to being named
  (off by default) **and the candidate chooses** "Show who referred me".
- **Small-count suppression (minimum 3).** Everywhere (results, Admin summary, referrer view), a shared count is
  hidden for any row where fewer than 3 people started. If exactly one row would be hidden, the smallest shown row is
  hidden too, so the hidden one cannot be worked out from the total.
- **Fairness.** Source and referral never change order, visibility or assessment, and no recruiter view shows which
  link a candidate came through. The candidate's invite record keeps its link code only so the right tally moves when
  they share or stop sharing.

### 6d. Job requests (requisitions) (decided 2026-12-13, rev 8)

- A **hiring manager** writes a request: title, why it is needed (up to 600 characters), headcount, target start,
  location (U.S.), pay range, and up to four suggested requirements of their own on top of the four core ones, which
  every request carries. The editor applies the 6a requirement rules, and the title, reason and any decision note are
  held to the same person-wording check.
- **States:** `draft -> submitted -> approved | changes | declined`; `changes -> submitted` (the manager edits and
  resubmits); `draft | submitted | changes -> withdrawn` (only the author, while open). Asking for changes and
  declining need a note. Every step is kept in the request's history: who did what, and when. Nothing is deleted.
- **Approval** (by an Admin, or the named approver, 6b) creates exactly **one unpublished draft job**, pre-filled
  from the request (title, reason, location, pay, headcount, the core four plus the suggestions, emphasis spread
  evenly, no candidates), and the request links to it. Declining creates nothing.
- **A declined or withdrawn request is never reopened.** The author starts again from it as a new draft, which links
  back to the original, so each decision stays on record.
- Requests are employer-internal: they hold no candidate data and never reach a candidate.

### 6e. Hiring-manager sharing, comments and compare (decided 2026-12-13, rev 8)

- **Share.** From a candidate's detail, an Admin or Recruiter shares the candidate with a hiring manager on that job,
  only for a published, open job. A share is a pointer to (candidate, job), never a copy: it has no field for a name,
  profile, source or link. Closing the job ends the share without showing any evidence. A hiring manager opening shared
  evidence makes the candidate see **Viewed** once for that job (5, step 9), with no identity passed.
- **Hiring manager workspace:** Shared with you (masked candidate view: Overview, Requirements, Evidence, Comments,
  Interview feedback), Compare and Requests.
- **Comments.** Members on the job comment on the evidence overall or per requirement of this job. Comments are
  employer-internal and never reach the candidate. Comments that describe the person (personality, age, gender
  pronouns, "fit", identity guesses, links) are refused with a reason. A hiring manager comments only on what was
  shared with them. Maximum 280 characters.
- **Ask to talk.** A hiring manager can ask the recruiter who shared the candidate to talk to the person. Asking
  reveals nothing; the recruiter decides.
- **Compare.** Up to **3** candidates for one job, picked from Review (a Compare toggle on each card; "Compare full"
  when three are picked), by ID search, or from short lists the viewer made themselves. Compare never lists the whole
  pool. Columns follow the **neutral order** of the pool whatever the pick order. Per-requirement cells only: **no
  totals, no combined score, no winner, no sorting**, and **no emphasis percentages** on Compare. "No evidence" and
  "Not assessed yet" are gaps, never low scores. Identity is masked unless this viewer revealed the person; a hiring
  manager always sees it masked and can compare only candidates shared with them.

### 6f. Interview kit and interview feedback (decided 2026-12-13, rev 8)

- **Kit.** Each job has up to **5 rounds**. A round has a name (up to 60 characters), a type (Work walkthrough,
  Technical deep dive, Live exercise, Systems design, Other), interviewers chosen from the team on the job (hiring
  managers included), and the **focus requirements** it covers, taken from the job's own requirements. Suggested
  questions per focus requirement: one from the requirement plus the "Questions to ask" for the candidate's evidence
  behind it (5a). Questions are never shown to candidates.
- **Feedback only after a reveal.** The Interviews tab (and a row in the Next step panel) appears only after
  Interested, and feedback is tied to that reveal: a later reveal after a reopen starts clean. Only interviewers
  assigned to a round give feedback for it.
- **Form.** Per focus requirement: one of **Supported in interview / Partly / Not shown / Not covered**, plus a
  short note (required unless Not covered), and an optional overall note. **There is no overall score, no stars and no
  hire or no-hire button.** Notes go through the comment check (6e), so they describe the work, not the person.
- **Independence.** Any assigned interviewer, recruiters included, sees the others' notes **only after giving their
  own**. A teammate on the job who is not interviewing sees them all.
- **Hiring managers** fill in theirs from Shared with you on the masked view (the form names Candidate #id).
- **Summary.** Notes side by side per requirement, with no totals, no counts of statuses, the same tone for every
  status and no winner styling. "Not covered" is a gap in what the interview reached, never a low rating.
- **Employer-internal.** Feedback and kit changes never reach the candidate. The recruiter still records the decision
  (6, step 6). See 8.5 for the counsel questions this raises.

### 6g. After Interested: next step, candidate updates and closing (decided 2026-12-13, rev 8)

- **Next step panel** (only after a reveal, per job and per reveal): copy contact details; **Send to my ATS**
  (adds name, profile link and a link back to the evidence; the ATS stays the record, and Truthboard keeps no stages and
  no tracking beyond "sent"; see `docs/ats-integration-workflow.md`); the recorded decision and follow-up; interview
  rows (6f); and an optional candidate update.
- **Fixed candidate updates.** The only updates an employer can send: "We'd like to talk", "We've moved forward with
  other applicants", "This role is on hold", "The role was filled". Each has fixed wording the candidate sees. **An
  update goes out only when the recruiter presses Send**; it needs an active reveal for this job and stays with that
  job. There is no free-text message. The internal decision and its note never reach the candidate, even alongside an
  update.
- **Closing a job** asks why: the role was filled, or closed for another reason. Closing hides its candidates, ends
  every reveal and share made for it (6.5), keeps decisions in the audit log, and **tells everyone who shared work
  with that job, revealed or not**: "The role was filled" or the neutral "This role was closed" (sent automatically,
  never offered in the recruiter's update picker). A revealed candidate also sees Access ended. No one is told twice.
  Reopening makes a draft; earlier reveals do not return.
- **Viewed.** Candidates see Viewed when a person at the company opens their masked evidence for a job, including
  views by hiring managers (5, step 9).

### 6h. Company settings (decided 2026-12-13, rev 8)

Admin only (others cannot open or change them). Nothing here can loosen a candidate privacy rule: approvals can only
add a check, templates keep their required lines, defaults are bounded, and every change is audited.

- **Roles and permissions:** the read-only matrix of 6b, generated from and tested against the enforced rules;
  probing it leaves no trace.
- **Approvals:** who approves job requests (any Admin, or one named active Admin); the optional **second OK before a
  reveal** (6.5), off by default, which needs at least two people who can reveal.
- **Notification templates** for the invite, referral and candidate-update emails: editable subject (up to 120
  characters) and intro (up to 600), with a live preview. **Required lines are locked** and added on every send
  whatever the saved text says: the invite link, "taking part is optional", "another way to show your skills", and the
  update in its fixed wording. Saved text fills only `{job}` and `{company}`.
- **Company defaults:** samples needed for "Enough evidence" on new jobs (1 to 4, default 2; each job can still change
  it), a read-only line that reveals are included with a safety limit, and a U.S. time zone (default Central).
- **Audit log:** every settings, second-OK, team and company change, with who and when. Never shown to candidates. A
  save that changes nothing adds nothing.

### 6i. Results report (decided 2026-12-13, rev 8)

- Per published or closed job (from the Jobs list or the job page), and an Admin summary for the current month.
- **Counts and timings only:** invite totals (opened, started, shared), profiles read (once per profile per job),
  reveals, decisions, candidate updates, "where candidates came from" (6c, with small-count suppression), time from
  publishing and from the first invite to the first reveal.
- A **time-saved figure, always labelled an estimate**, with its assumption stated and editable (default: a resume
  screen takes 8 minutes, a profile read 3).
- It shows **no** candidate rows, ids, names, notes or scores, no ranking or comparison of people, nothing about
  protected characteristics, nothing about who responded to an invite, and no decision notes or which way decisions
  went. Exports (CSV summary, printable view) carry the same content.
- Reveals, decisions and updates by teammates count in Results even though they are not in your own review list.

## 7. Truth layer

### 7.1 Pipeline per candidate and job version
1. **Extract**: read the snapshot of each ingested Source into Excerpts and proposed Receipts.
2. **Score**: rate each core dimension from approved Receipts only. Initial dimensions:
   depth of AI tool use, shipped work, judgment about when not to use AI, recency.
3. **Cite**: every score names its Receipts (id + version); otherwise `no_evidence`.
4. **Explain**: plain-language reasons per score, and the quoted excerpt behind each.
5. **Summarize**: per-receipt, per-source and per-candidate evidence summaries (4b, 7.6).

### 7.2 Scoring contract
- **Scale and anchors**: each dimension scored 0-4 against written rubric anchors
  (generic anchors: 0 no evidence; 1 claimed, low specificity; 2 one specific, checkable
  instance; 3 multiple specific, checkable instances; 4 sustained, checkable, with outcomes
  and evidence of verification of AI output). Dimension-specific anchors live in a versioned
  rubric document, reviewed by an I/O-psychology-qualified reviewer and counsel before launch.
- **Dimension set and weights**: the dimension set for a job is the four core dimensions
  (always present and locked, rev 8) plus at most four company-defined dimensions (the employer's own requirements,
  6a). Bounds: each core dimension 10%-50%; each
  custom dimension 5%-20%; all custom dimensions together at most 30%; weights sum to 1. A requirement with no
  assessment against its current wording is "Not assessed yet", a gap distinct from `no_evidence`; it is never shown
  as a score.
  Proposed weights are normalized by projection onto this bounded set (deterministic,
  logged). A configuration with no feasible solution is **rejected**, not silently adjusted.
- **Combined evidence score (internal only)** = sum(weight_i x score_i) / 4 over **all** dimensions
  in the job's set (weights sum to 1, so the denominator is fixed); a dimension with `no_evidence`
  contributes 0. It exists for adverse-impact and quality testing (8.2) and is **never displayed,
  never used to order, group, hide or recommend** (1a). Weights express how much each requirement
  matters to the job and are shown beside each requirement; they do not rank candidates. A
  `no_evidence` requirement is displayed as a gap, never as a low score. Custom-dimension scores
  are never compared across companies.
- **Confidence** per dimension: high = 3 or more approved Receipts across 2 or more
  distinct sources, at least 2 with direct (not self-described) evidence; medium = 2 Receipts
  or 1 direct; low = otherwise. A source is the underlying channel, repository or site, so twelve
  Receipts from one channel are one source (4b). Confidence is displayed beside every score.
- **Valid outputs**: either a numeric score (1-4) citing approved Receipts, or `no_evidence`
  (0, no citations required). A numeric score with no valid citation is rejected. A
  candidate with all dimensions `no_evidence` is a **complete** Evaluation: every requirement is displayed
  as a gap labelled "no evidence", not an error. Its internal aggregate is zero; that figure is used only
  for testing, is never displayed, and produces no rank or order.
- **Evidence sufficiency, not a cutoff.** A candidate is listed under "Enough evidence" when
  their count of approved, usable receipts is at least the job's minimum (1 to 4, default 2) and
  under "Not enough evidence yet" otherwise. The grouping depends only on that count, never on a
  score, and never hides anyone (1a). A candidate whose Evaluation is pending, in error or stale
  is shown as "being re-evaluated", never with an old score.
- Evaluations are keyed by (approved-input-set hash, job version, rubric/prompt/model version,
  recency band) and cached on that key; any change to a Receipt, job version or rubric invalidates it.
- **Recency is time-dependent.** Every Evaluation stores an `as_of` date. Recency bands are
  0-6, 6-12, 12-24 and over 24 months since the Receipt's evidence date (4). A scheduled job re-evaluates when
  any Receipt crosses a band boundary, and `valid_until` is the next boundary across the approved input set (4; null if none), so a
  score cannot stay "fresh" indefinitely even if the scheduler fails.

### 7.3 Reproducibility
Each Evaluation stores exact input versions, rubric and weights, model id and
configuration, prompt version, and outputs. Because model output can be non-deterministic,
the stored result is the record of truth; re-running produces a new Evaluation, not an overwrite.

### 7.4 Prompt-injection boundary
- Extraction and scoring run in isolated model calls with **no action tools and no secrets**.
- Outputs are constrained to schemas; the server validates every citation (cited Excerpt
  must exist and be attributable to an approved Receipt) and rejects numeric scores that cite nothing.
- **Score-to-rubric support check**: a separate, independent validation pass (different
  prompt, no access to the first pass's reasoning, also toolless) must confirm each numeric
  score is supported by its cited Excerpts under the rubric anchors; scores it cannot
  support are lowered or marked `no_evidence`. Explanations are generated from validated
  scores and quoted Excerpts only.
- **Acceptance criteria (paired tests)**: for each injection case, run the clean input and the
  injected input and compare **validated structured outcomes** (per-dimension scores, weights,
  the internal aggregate, the neutral list order (which must not change at all), and the set of claims in the explanation), not wording. Ordinary
  run-to-run variance is measured on repeated clean runs, and an injected difference beyond
  that baseline fails the build. Independently, any score or weight change must trace to a
  supporting cited Excerpt or validated justification; an unsupported change always fails.
- Weights produced from job descriptions/company pages are clamped by the bounded weight
  policy (7.2) regardless of what the text says, **and each weight must carry a short
  job-relatedness justification quoting the job text**; an independent validation pass checks
  each justification, and the recruiter approves the final weights (6, step 3). Weights
  without a validated justification fall back to the default profile.
- Evidence returned through MCP to recruiter or candidate agents is marked as untrusted
  content in the tool result.
- Tests cover indirect injection via every input: bio, transcripts, documents, link text,
  job descriptions, company pages, candidate comments.

### 7.5 Masking
- Scoring input excludes name, photo, LinkedIn URL, channel, and source URLs, and strips
  attributes that could reveal protected characteristics where feasible.
- **Recruiter-facing text separates two kinds of content.** (a) *System statements*: controlled
  templates populated with validated scores, rubric labels, weights, confidence and evidence-sufficiency
  counts; these need no candidate approval. (b) *Candidate-specific facts and quotations*:
  every one must be supported by the candidate's approved redacted fragments and is validated
  against the approved disclosure set; anything else is blocked, and a new disclosure needs
  renewed candidate approval. Free-form generated text containing candidate facts is not allowed
  outside this validation.
- Pre-reveal display uses only the candidate-reviewed redacted view; the product copy says
  "identity masked", not "anonymous".
- (rev 8) The portfolio link is an identity field: shown to a recruiter only under an active RevealGrant, never to a
  hiring manager, never in scoring input. "Explain this work" notes are candidate text shown pre-reveal, so they are
  refused when they carry links, emails, handles or the candidate's name (5a). Generated "Questions to ask" are
  recruiter-facing text under (b). Proof-link and first-run titles never use a username or personal domain.
- (rev 8) Hiring managers always receive the masked view, whatever any recruiter has revealed (6e).

### 7.6 Evidence summaries

The per-receipt, per-source and per-candidate summaries (4b) are recruiter-facing generated text
containing candidate-specific facts, so they fall under 7.5(b).

- **Inputs**: approved, redacted receipts and excerpts only, in a toolless call with no secrets.
  No identity fields, source URLs or hidden terms reach the model.
- **Required content**: what the evidence shows, what it does not show (including any
  counter-evidence), how far to trust it (the confidence reasons, with self-reported figures
  marked as such), and coverage (receipts scored, sources).
- **Every line cites and is sectioned.** A line carries the ids of the approved receipts it rests on
  and the section it belongs to ("what the evidence shows" or "what it does not show"). A line with
  no citation, an unknown section, or citing a receipt that is not approved, is dropped.
- **Describe, never judge.** A summary never recommends, ranks or labels a person (1a), never
  refers to or infers a protected characteristic, and never contains a term the candidate had
  hidden. A deterministic check drops any line that does; it is a heuristic backstop, not the
  primary control. The primary controls are the redacted input, the independent support check
  below, and a person being able to open every cited receipt.
- **Independent support check.** A separate toolless pass confirms each line is supported by its
  cited receipts; unsupported lines are dropped, as in 7.4.
- **Counter-evidence coverage is checked after vetting.** Every approved receipt that weakens a
  score must still be cited by a kept line in the "what it does not show" section; a positive line
  citing the same receipt does not count. If vetting dropped the last line citing one, the summary
  is incomplete: it is regenerated safely or withheld, and is never shown with the counter-evidence
  missing (4b). The deterministic check reports this as `complete: false`.
- **Audit and failure.** Dropped lines and their reasons are logged. If no line survives, or the
  summary is incomplete and cannot be regenerated, the view says "No summary available" and the
  scores, quotes and receipts remain visible.
- Summaries state they are written by an AI from the approved receipts only and do not recommend
  anyone.

## 8. Privacy, compliance, retention

### 8.0 Who is responsible (2026-12-13)

Product design from published rules, not legal advice. Settled rules are applied below as decided; only judgment
calls are left for counsel (13a, "Counsel: judgment calls only").

Rules this section relies on (section numbers to verify against the official text before launch):
- **NYC Local Law 144** (NYC Admin. Code §§ 20-870 to 20-874) and the **DCWP rules** (6 RCNY §§ 5-300 to 5-304, in
  force April 2023).
- **California Civil Rights Council FEHA rules on automated-decision systems** (Cal. Code Regs. tit. 2, employment
  regulations; effective Oct 1, 2025).
- **California CPPA rules on automated decisionmaking technology (ADMT)** under the CCPA (Cal. Code Regs. tit. 11;
  compliance by Jan 1, 2027).
- **EEOC Uniform Guidelines on Employee Selection Procedures** (29 C.F.R. Part 1607) and EEOC and California guidance
  on voluntary self-identification.
- *Mobley v. Workday* (N.D. Cal.): a vendor of hiring software can be liable as the employer's agent.

**Employer duties.** Under all of the rules above the obligations sit on the employer (or employment agency, or, for
the CPPA, the business using the tool):
- **Notice.** NYC: tell candidates the tool is used and which job qualifications and characteristics it assesses, with
  the right to ask for an alternative process or accommodation, given at least 10 business days before use on the
  careers site, in the job posting or by mail (timing marked "verify"). CPPA: a pre-use notice with a specific,
  plain-language purpose and how the tool works (generic wording isn't allowed); it may be combined with the notice
  at collection.
- **Bias audit.** NYC: an independent auditor before first use and every year after, with a published summary.
- **Alternative process and opt-out.** NYC: a way to ask for an alternative process or accommodation. CPPA: an opt-out,
  with narrow exceptions; one is a human appeal to a reviewer with authority to overturn. A business relying on an
  exception names it in the notice, or states the right to appeal to a human.
- **Records.** California FEHA ADS rules: keep employment records, including automated-decision system data, for at
  least 4 years from the later of the record's creation or the personnel action. (The final text narrowed the
  definition of ADS data.)

**Truthboard's tooling makes each duty default-on**, so an employer meets it by using the product as built:
- Notice: the candidate pre-use notice and the employer posting notice (8.1a), both generated from the job's
  published requirements.
- Audit: the DCWP calculation, the public summary at `#/fairness` and continuous monitoring (8.2), with voluntary,
  separate self-identification as the data source.
- Alternative process: "consider me without AI ratings" (opt-out) and human review of any rating, both named in the
  notice, both tracked to resolution.
- Records: the 4-year schedule and the restricted archive (8.3), listed read-only in company Settings → Records.

**Contract terms (agent risk).** Because the employer is liable and a vendor can be liable as its agent, the customer
contract: (a) assigns the notice, posting timing, audit publication and alternative-process duties to the employer and
says Truthboard's tooling supports them; (b) forbids switching the defaults off or using ratings as an automatic
rejection or a combined score; (c) commits Truthboard to running and supplying the bias audit data, keeping records
for the schedule and giving notice of material changes to the tool; (d) allocates indemnity for each side's own
failures. The final terms are a counsel judgment call (13a).

**Vendor-as-agent exposure.** Truthboard designs as if it could be the employer's agent: the product never rejects,
never ranks and never combines scores (1a), a person makes every decision, and every duty above is on by default
rather than an option. Selling copy makes no compliance guarantee (C8).

(rev 9) With no hosted service (2b), "Truthboard" as a vendor in this section means whoever operates a copy, and the
"customer contract" is the operator's employer terms, offered as a template under "Templates for operators" (14.7). The
project itself has no customers and sells nothing.

### 8.1 U.S.-only scope
- The service is offered only in the United States: jobs must have a U.S. location,
  terms limit use to U.S. users, and signup/job posting flows reject non-U.S. jobs.
  No EU/UK/other-region compliance work is in scope, and the service is not marketed outside the U.S.
- (2026-12-13) Within the U.S. the service is open in every state. What varies by state is only whether the AI
  ratings are on (2, AI ratings; 8.1a). A job's location decides; a state with ratings off still gets the whole
  product with the evidence-only view.
- State and federal U.S. laws still apply and must be resolved **before schema is final**
  (see build step 0). Counsel to confirm which apply and how; candidates to check include:
  federal anti-discrimination law (Title VII, ADA, ADEA) and EEOC adverse-impact guidance;
  **FCRA** (whether compiling candidate information for employers' hiring decisions
  could make the service a consumer reporting agency); NYC Local Law 144 (bias audit and
  candidate notice for automated employment decision tools); Illinois AI-in-employment
  and video-analysis statutes; Colorado's AI Act; California ADS rules and CCPA/CPRA;
  and state biometric/privacy laws. This list is a starting point, not legal advice.
  (2026-12-13) The published rules of NYC LL 144 and the DCWP, the California FEHA ADS rules, the CPPA ADMT rules
  and EEOC self-identification practice are applied as settled in 8.0-8.3; for those, only the judgment calls in 13a
  (J1-J6) remain for counsel.
- Required product capabilities regardless: candidate notice and consent to AI evaluation,
  an accommodation request route, a human review/correction route for any Evaluation,
  retained audit data enabling adverse-impact testing, and explanations for every verdict.

### 8.1a Compliance mandate (decided 2026-11-05)

The product must comply with all applicable U.S. federal, state and local law. There are
no workarounds, loopholes or "good enough" exceptions.

- **Compliance register**: a maintained document listing every federal, state and local
  law/regulation that applies to the product (employment, automated-decision tools,
  privacy, biometric, consumer reporting, accessibility, consumer protection, email/
  notification rules, data breach, record retention), the obligation it creates, the
  product control that satisfies it, the test or evidence that proves it, and an owner.
  Built with counsel in build step 0; no feature ships without a register entry for any
  obligation it touches.
- **Counsel sign-off is a launch gate**: written sign-off from qualified U.S. employment
  and privacy counsel on the register, the consent text, notices, bias-audit approach and
  the FCRA determination. Engineering cannot declare compliance; counsel does.
- **Jurisdiction-aware controls**: laws attach to where the candidate or job is located.
  The system records candidate and job location and applies per-jurisdiction obligations
  (e.g. required notices, audits, consent wording, retention). (Revised 2026-12-13.) The product
  **serves every U.S. state**; what is gated per jurisdiction is the **AI ratings** (2, AI ratings). If an
  automated-decision obligation for a jurisdiction is not yet implemented and signed off in writing by
  counsel, ratings stay **off** for jobs there: no scores, confidence, meters, grouping or anything derived
  from them are computed for display or shown, and recruiters read the evidence by requirement instead. All
  other obligations that apply everywhere (privacy notices, consent, retention, accommodation and human-review
  routes, anti-discrimination rules) still apply in every state. Turning ratings on for a state is a code change
  through the merge gate, after counsel's written sign-off for that state, referenced from `docs/compliance/`.
- **Runtime compliance gate**: counsel defines applicability rules (including remote and
  multi-location roles, employer nexus, and unknown or conflicting location). The system
  computes a versioned `EligibilityDecision` per (candidate, job) from those rules and
  enforces it at **evaluation, display and reveal** (list order and grouping are display). It decides
  whether **ratings** are on for that pair; it does not refuse the job or the candidate. Prerequisites such as
  required notices, current bias audits, waiting periods and accommodation holds are runtime checks, not
  launch paperwork; if one expires, is missing or changes, the ratings are switched off for the affected
  jobs automatically and the evidence-only view takes over. Unknown or conflicting jurisdiction **fails closed
  to ratings off**.
- **Evidence-only view (counsel to confirm)**: the evidence-only view still uses AI to extract approved excerpts
  and to place each under the requirement it cites. Counsel must confirm in writing that showing evidence without
  ratings falls outside the automated-decision rules (NYC LL 144, Colorado's AI Act, Illinois, California ADS
  rules and the rest of the register) before a ratings-off state is served live (8.5 C10). If counsel finds the
  placement itself covered, the fallback is the approved excerpts with no requirement placement.
- **Ongoing duty**: a recurring legal-change review (at least quarterly and on any new
  statute/ordinance affecting hiring AI); each change updates the register, tests and,
  where needed, the product, before the effective date. Bias audits and impact
  assessments are scheduled and retained as the laws require.
- **Compliance tests**: obligations that can be tested (notices shown, consent recorded,
  retention honored, audit data present, blocked jurisdictions refused) have automated
  tests in CI; a failing compliance test blocks release.

- **Notices (settled, 2026-12-13; 8.0).** Where AI ratings are on:
  - The **candidate pre-use notice** is shown before the candidate first shares with the job and recorded with its
    version and state. It lists the job's actual published requirements (NYC: the qualifications and characteristics
    assessed) and says specifically what the AI does (CPPA: a specific purpose, no generic wording): it rates the
    approved excerpts against each listed requirement, 0-4, with no overall score and no automatic rejection; it uses
    only approved excerpts; a person decides. It names **the right to opt out** (be considered without AI ratings) and
    **the right to a human review** of any rating, plus accommodation, the bias audit summary and the 4-year retention.
    The opt-out is offered outright, so no CPPA exception is relied on. Final wording is a counsel judgment call.
  - The **employer posting notice** is a ready-to-paste block on the Job page and in the invite dialog, for the job
    posting and the invite email: that the tool is used, the published requirements, how it works, how to ask for an
    alternative process or accommodation, and the bias audit link. It shows only for ratings-on jobs, with the line
    "Post at least 10 business days before using AI ratings where NYC rules apply (verify)." Whether the runtime gate
    holds ratings off for a NYC job until 10 business days after the notice is posted is part of the NYC
    verification (13a, J6).

### 8.2 Fairness controls
- Prohibited criteria are blocked (6a). Adverse-impact testing of downstream selection outcomes
  (score distributions, evidence-sufficiency grouping, recruiter Interested rates by list position,
  and recorded decisions), using lawful,
  counsel-approved data collection (e.g. voluntary self-identification) and methodology; run
  before launch and periodically, with documented results and remediation.
- Accommodation requests and human-review requests are tracked to resolution.
- **Bias audit method (settled, 2026-12-13; NYC DCWP rules).** Truthboard has no overall score, so each requirement
  is audited on its own:
  - **Scoring rate**: the share of a category rated above the median rating of everyone rated on that requirement.
  - **Impact ratio**: a category's scoring rate divided by the highest category's scoring rate in its group.
  - **Categories**: sex, race or ethnicity, and sex by race or ethnicity (intersectional), from voluntary
    self-identification only.
  - A category under **2%** of the data may be left out of the impact ratios only with a written justification; its
    count is still reported. Operators enter the justification and it goes to the audit log. Categories of 2% or more
    can't be excluded.
  - The number of candidates in the **unknown** category (didn't self-identify) is reported and kept out of the rates.
  - 0.8 is shown as the "four-fifths rule of thumb (screening line, not a legal threshold)" (Uniform Guidelines,
    29 C.F.R. § 1607.4(D)).
  - The public summary (`#/fairness`) shows the audit date, the auditor and their independence, the data period, the
    next due date (yearly) and the results per requirement. Auditor selection and pooled multi-employer data are
    counsel judgment calls (13a, J3).
  - Operator monitoring runs the same calculation per requirement and quarter, from aggregates only, with groups under
    5 suppressed and no candidate ids.
- **Self-identification (settled, 2026-12-13; EEOC / Uniform Guidelines, California guidance).** A separate, optional
  candidate step (Settings → Self-identification), stated to be voluntary, for record keeping and fairness audits only
  and never used in decisions, with "Prefer not to say" on every field and no effect of declining. It is stored apart
  from the profile and evidence (its own record; `S.selfId` in the prototype), is never shown to employers or hiring
  managers in any view, compare, grid or results (tested), is not part of any candidate projection, and reaches
  monitoring and audits only as suppressed aggregates. It is included in the candidate's own export.

### 8.3 Retention and deletion
- **Candidate deletion** immediately stops all operational access: recruiters, agents and
  product features can no longer read the data, RevealGrants are revoked, and caches and
  search indexes are purged. Because applicable law may require retention (for example
  employment-records rules, legal holds during a charge, bias-audit data), what is then
  kept, by whom, and for how long is set by a **counsel-approved retention and legal-hold
  schedule**: retained records move to a restricted archive that no product feature or
  recruiter can read, are purged as soon as lawfully permitted, and the exceptions are
  explained in the privacy notice. Where no retention duty applies, data is purged.
  Backups age out on a stated schedule. Logs keep only pseudonymous IDs, not content.
- **Deletion generations**: each candidate has a deletion generation counter and a
  tombstone on deletion. Every queued or in-flight ingestion, extraction, scoring or
  notification job carries the generation it started under, is cancelled on deletion, and
  must re-check the generation at commit in the **same atomic operation** as the write; a
  mismatch discards its output. A **deletion ledger** is stored outside any restorable data
  store so it survives backup rollback; tombstones are kept through the full backup and retry
  horizon. After a restore, the ledger is replayed **before any restored data is served**
  (fail closed until replay completes).
- Withdrawing or invalidating a Receipt immediately suppresses it and invalidates every
  dependent Evaluation; recruiters see "being re-evaluated", not stale scores.
- An external video disappearing is **link loss** (Receipt invalidated per 4a), distinct
  from a deletion request. Stored snapshots exist to keep evidence stable while the
  candidate's account lives; they are deleted with the candidate.
- Model providers: use zero-data-retention / no-training terms and document them.
- AccessLog entries about a deleted candidate are pseudonymized, not kept with content.
- **Retention schedule (settled, 2026-12-13; California FEHA ADS rules).** Kept for **4 years from the later of the
  record's creation or the hiring decision (personnel action)**, everywhere, so one period holds in every state:
  assessment **inputs** (the approved excerpts rated and the requirement versions rated against), assessment
  **outputs** (ratings and their reasons and citations), **reveal and decision records**, and **notice and
  alternative-request records** (notice version seen, opt-out, accommodation and human-review requests and their
  handling). Bias audits and their aggregate data: 4 years from the audit. Self-identification: 4 years, stored apart.
  Company Settings → Records lists this read-only.
- **Deleted candidates.** On deletion the records above leave every product view at once and move to the **restricted
  archive**: every access is logged, no employer, recruiter, hiring manager or product feature can read it, and it is
  purged when the 4 years end. The candidate's export says so in its retention section. How deletion requests and the
  4-year duty fit together (including CCPA deletion exceptions) is a counsel judgment call (13a, J1).

### 8.4 Other privacy rules
- Identity hiding is enforced **server-side** by the single authorization layer: identity
  fields are never sent to a recruiter's browser or agent before an active RevealGrant.
- Candidates can export all data and delete their account.
- We do not host video. Uploaded documents are private and served only through our
  proxy, which runs the authorization check (including an active RevealGrant for
  identity-restricted material) on **every request**; no long-lived or shareable URLs are
  issued, so revocation is immediate.
- Publication-rights attestation (5) plus takedown route for evidence containing
  third-party secrets or personal information.
- Candidates consent up front to AI evaluation, what it uses, and what recruiters and
  their agents can see.
- (rev 8) The proof-of-work link (5a) is a public, long-lived URL by the candidate's choice. It serves approved
  excerpt text only, never raw documents or originals, re-checks on every request that the link is on and the excerpts
  are still approved, and stops immediately when turned off or the account is deleted (8.3).

### 8.5 Rev 8 decisions that touch counsel-gated obligations

The owner decisions of 2026-12-13 are written into this spec as decided. None of them removes an obligation in 8.1a or
8.2. Where one could conflict, the obligation stays in force, the conflict is listed here, and counsel resolves it
before the affected feature serves a live jurisdiction (the runtime compliance gate of 8.1a fails closed meanwhile).

| # | Decision | Obligation it touches | Position until counsel decides |
|---|---|---|---|
| C1 | Employer's own requirements usable when labelled "not yet audited" (6a) | 6a: an accountable human reviewer approves every custom or ambiguous dimension before use; 8.1a bias audit; 8.2 adverse-impact testing | Obligation stands. Allowed in the prototype and in instances that serve no live jurisdiction (there is no pilot, 2b). In a live jurisdiction a job with an unreviewed own requirement is not eligible (8.1a gate) until counsel sets the review route. |
| C2 | Interview feedback per requirement (Supported / Partly / Not shown / Not covered) recorded by people after a reveal (6f) | 8.2 outcome testing covers "recorded decisions"; selection-procedure record-keeping; 8.3 retention schedule | Counsel decides whether interview feedback is part of the selection procedure under audit and how long it is kept. It is stored so it can be included in outcome testing and retention. |
| C3 | Feedback, comments, decision notes and job requests are employer-internal and never reach the candidate (6e-6g) | 8.1 candidate rights: access/"right to know" requests (e.g. CCPA/CPRA covers applicant data), human review and correction routes | "Never shown in the product" is a product rule, not a refusal of a lawful access request. Counsel decides what a data-access request must return; these records stay exportable through the compliance path (6.6). |
| C4 | **Withdrawn 2026-12-13: there is no free pilot (2b).** Free pilot confirms a work-email domain instead of DNS (2b, 6 step 2) | 6.5 eligibility review before first reveal; domain verification required to publish and reveal (authz deny reason `company_domain_unverified`) | Operator approval by hand stays mandatory; the authz contract gains an explicit "pilot, email-confirmed" eligibility state rather than treating it as domain-verified. Not counsel-gated, but recorded because it relaxes 6.5. |
| C5 | Usability review: Jev reads a third-party portfolio site and writes findings about it (5a) | 8.1a/consent: candidate notice and consent to AI evaluation; FCRA and AEDT scoping; third-party personal data on captured pages | Candidate-only and never part of any assessment, which keeps it outside employer decisions. The consent text (5, step 2) must cover it (a material change needs re-acceptance), and counsel confirms it stays out of AEDT/FCRA scope. Captured pages follow the 8.3 retention schedule. |
| C6 | Proof-of-work link, named mode, publishes identity with evidence (5a) | 8.1 notice and consent; 8.3 deletion | Opt-in per candidate, covered by the consent text and privacy notice; deletion kills the link at once. |
| C7 | Compare puts up to 3 candidates' per-requirement scores side by side (6e) | 1a legal posture (covered AEDT output); 8.2 funnel testing | Treated as covered display, like the grid. Compare usage is logged for outcome testing if counsel requires it. |
| C8 | Results time-saved estimate on a sales-relevant page (6i, 2b) | 8.1a register: consumer protection | Always labelled an estimate with its assumption shown; no compliance guarantees in selling copy. |
| C9 | Hiring managers and interview feedback add new readers of candidate evidence | 8.1a eligibility decision enforced at display; AccessLog | Every hiring-manager read re-checks the EligibilityDecision and is logged like a recruiter read; the candidate sees Viewed. |
| C10 | (2026-12-13) Open in every state, with the evidence-only view where AI ratings are off (2, 8.1a) | 8.1a automated-decision obligations; 1a legal posture; 8.2 adverse-impact testing | Ratings stay off in every state but Texas until counsel signs off per state in writing. Counsel confirms that the evidence-only view (AI-extracted excerpts placed by requirement, no score, grouping or summary) is outside the automated-decision rules before a ratings-off state is served live; until then ratings-off states are served only in the prototype and in instances that serve no live jurisdiction. Interview feedback (C2), comments and reveals are recorded the same way in every state for outcome testing. |
| C11 | (2026-12-13) 4-year retention of hiring records, with a restricted archive after a candidate deletes (8.3) | Candidate deletion (8.3, 8.4); CCPA deletion rights; California FEHA ADS 4-year records rule | Records are kept 4 years in a restricted, access-logged archive no employer can read; everything else is deleted at once. Counsel confirms the deletion-versus-retention position (J1). |
| C12 | (2026-12-13) Pre-use notice and employer posting notice generated from the published requirements (8.1a) | NYC LL 144 notice and 10-business-day timing; CPPA ADMT pre-use notice | Both are on by default for ratings-on jobs. Final wording (J2) and the NYC timing verification (J6) are counsel judgment calls. |
| C13 | (2026-12-13) Voluntary self-identification feeds the bias audit (8.2) | EEOC / Uniform Guidelines record keeping; NYC DCWP audit data; privacy | Separate, optional, never shown to employers, aggregates only with small-count suppression. |

## 9. Notifications and reveal side effects

- Interest, RevealGrant, AccessLog event and an Outbox entry are committed in **one transaction**.
- Notifications (in-app and email) are delivered from the Outbox with an idempotency key
  (recruiter, candidate, job), so retries never duplicate and a crash cannot lose one.
- Every reveal creates a durable in-app Interest record the candidate can always see; it is
  never suppressed. Caps, digests and suppression apply only to email/push delivery
  (per-company and per-candidate limits); candidates can mute or block a company. **Built (2026-12-13):** mute stops
  non-required notices from a company (reveal notices and data-request replies always arrive); block is separate.
- (rev 8) The safety-limit check and increment (2b) are in the same transaction as the grant; with a second OK on
  (6.5), nothing is written to the grant, the log or the outbox until the second OK approves.
- (rev 8) Employer-sent emails (invite, referral, candidate update) use the company's templates with their locked
  required lines (6h). Referral links are sent by the referrer, never by Truthboard.
- (rev 8) Candidate updates (6g) are outbox entries created only by the recruiter's Send, idempotent per (job,
  reveal, update code). Job-closing notices go to everyone who shared work with the job, once per candidate and job.
- (rev 8) A Viewed entry is written once per (candidate, company, job) the first time a person at the company opens
  the masked evidence; it carries no reader identity.

## 10. Agent access (MCP)

One MCP server per side, OAuth via Clerk so an agent acts as that user with exactly
that user's permissions, including identity masking (the same authorization layer).

- Candidate tools: read profile/receipts/scores; add or update bio and sources; *propose*
  receipt edits or rejections; read interest notifications. **Approving a receipt for
  recruiter visibility is first-party-UI-only**: the candidate previews the exact redacted
  view and confirms, and the confirmation is bound to a hash of that view; any change to the
  view invalidates it. No agent call can approve or publish.
- Recruiter tools: create/edit jobs; list candidates for a job (masked); read
  receipts and verdicts. **There is no tool that performs Interested.** An agent may
  *request* a reveal.
- **Reveal approval protocol**: a request creates a short-lived, single-use authorization
  bound to recruiter, company, job and candidate. The recruiter approves it in our own
  authenticated UI. The server consumes it atomically. An agent-supplied "confirmed" flag
  is never accepted; replays and cross-binding use are rejected.
- Tokens are scoped, revocable, and rate-limited; spend counts toward quotas (11.4).
- Evidence returned to agents is labelled untrusted content (7.4).
- (rev 8) No agent tool covers the rev 8 areas (sharing, comments, interview feedback, job requests, settings,
  invites, results, proof links, usability reviews) until a spec revision adds one (13a). If added, the same
  authorization layer applies, and an agent can never give interview feedback, approve a request or a second OK, or
  send a candidate update on its own.

## 11. Quality and security process

### 11.1 Review loop
- Thin vertical slices, each with tests, each reviewed by Codex for security and
  correctness. **After every fix Codex re-reviews**, repeating until a pass is clean.
  A fix is not done until its re-review passes. Disagreements are written down with reasons.
- Highest-scrutiny slices: authorization layer and reveal, approval/receipt state machines,
  file upload and parsing, egress, company verification, MCP auth and approval protocol,
  prompt-injection handling.

### 11.2 Required tests (adversarial)
Hidden identity requested without a grant (web, MCP, signed URL, subscription); reveal
after membership removal, job closure, block, or deletion; scoring an unapproved or
invalidated receipt; editing a receipt to change its meaning while keeping citations;
injection via bio/transcript/documents/job text/company page; double-click and retried
Interested; replayed or cross-bound reveal approval; cross-tenant access; fake-company
reveal harvesting; quota exhaustion; SSRF and redirect attacks; malicious documents.
Approving past the 12-receipt cap; a summary line that cites an unapproved receipt,
recommends or judges a person, names a hidden term or a protected characteristic; counter-evidence
omitted from a summary, including when vetting drops the only line that cited it; a candidate hidden because of a score or a minimum-receipts change; any list order that depends
on a score or on the order candidates were supplied in.
(rev 8) A hiring manager reading identity, source URLs or the portfolio link (including after the recruiter
revealed); a hiring manager reading an unshared candidate, another job's candidate, or a share after the job closed;
a hiring manager or Reviewer revealing; a hiring manager approving their own or any request; approval by an Admin who
is not the named approver; a reopened declined or withdrawn request; interview feedback before a reveal, by an
unassigned member, or read before giving one's own; feedback, comments, decision notes or requests reaching a
candidate; person-describing wording in a requirement, request, comment or feedback note; a core requirement removed
or renamed; own requirements over four or over 30%; an invite or source tally that identifies a responder (including
via a lone hidden count); a referrer named without opt-in; source affecting order or visibility; the 101st reveal of
a day; any way to buy reveals; any pricing, plan, billing or pilot route, link or text; a second OK approved by the asker; a template saved without its locked lines; a non-Admin changing settings;
a candidate update without Send or without an active reveal; free text reaching a candidate; a closed job not telling
an unrevealed sharer; Compare with more than 3, a total, a winner, emphasis percentages, or pick-order columns; a
results export containing a candidate id, note or score; a usability review or evidence check visible to anyone but
the candidate; a proof link serving a withdrawn excerpt, identity in hidden mode, or working after it was turned off.

### 11.3 Single egress service
All outbound fetching (video links, generic links, company URLs, domain-verification
checks) goes through one restricted egress service: DNS resolved and validated, every
redirect re-validated, internal/private/metadata addresses blocked, byte and time limits,
allowlisted schemes and hosts where applicable. Connections are **pinned to the validated
IP address** (no re-resolution between validation and connect, defeating DNS rebinding).
Document parsers have hard caps on decompressed bytes, pages, CPU, memory and wall time,
and run sandboxed, reject
active content, escape all rendered output, and uploaded files are served from an
isolated origin.

### 11.4 Cost and capacity
Caps on video duration and per-evaluation spend, plus per-candidate, per-company and
global daily spend limits. Evaluation work goes through a queue with concurrency limits,
extraction is deduplicated by content hash, evaluations are cached on their input key,
and re-checks are rate-limited. MCP automation counts toward the same quotas.

### 11.5 Dependency hygiene
Start on the latest stable versions of every package (verified at scaffold time, not
from memory). Lockfile committed, audit clean of high/critical findings as a CI gate,
automated update PRs, secrets scanning, a dependency re-check before each slice is
declared done and before any production deploy, and pinned Node and package manager versions.

### 11.6 Final gate
Full-repo security pass before any production deploy.

## 12. Suggested build order (to refine in the implementation plan)

0. **Pre-schema gates**: (a) U.S. legal scoping with counsel, including the FCRA question
   (8.1); (b) video ingestion spike for YouTube and Vimeo (4a); (c) authorization matrix
   written out and reviewed (6.5). Schema is not finalized until these land.
1. Project skeleton, Clerk auth (LinkedIn), Convex schema, authorization layer, CI,
   Codex review wiring, egress service.
2. Candidate profile, sources, excerpts, receipts, state machines, preview/approval, the
   12-receipt cap and source grouping (4b).
3. Company, domain verification, job posting, clarity check, weighting profile.
4. Truth layer: extract, score, cite, explain, summarize (7.6), validation, caching.
5. Recruiter review (evidence lists, summaries, decision record), Interested + RevealGrant + outbox + AccessLog + quotas.
6. MCP servers (candidate, recruiter) with the approval protocol.
7. Fairness testing, hardening, full security review, launch prep.

Rev 8 adds employer workflow and candidate-extra slices (roles and authz extension, settings, the reveal safety limit (2b; no pricing or pilot),
invites and sources, job requests, hiring-manager sharing, interview kit and feedback, after-Interested, results,
candidate extras, usability review). Their order and dependencies are in `docs/codex-build-plan.md`. The build stays
prototype-first; real authentication goes live last and live keys are added at the end (L0).

## 13. Open items

- Final product name.
- "jev ai" from the original notes is unidentified; confirm what tool was meant.
- Which video-analysis approach per host (decided by the spike in step 0).
- Spend cap numbers.
- Whether to add the LinkedIn ownership-code check after launch.
- Counsel engagement and timing for U.S. legal review (launch gate, see 8.1a).
- Counsel and an I/O-psychology reviewer to confirm the 12-receipt cap, the default minimum of
  2 usable receipts and the highlight rules (4b), and to determine whether per-requirement scoring,
  the internal combined score used for testing, and evidence-sufficiency grouping fall within any applicable automated employment
  decision law. The product assumes they do (1a) until counsel says otherwise in writing.
- Counsel items raised by rev 8: C1-C10 in 8.5.
- Counsel items raised by the settled-rules pass: C11-C13 in 8.5. The open counsel questions are only the judgment
  calls J1-J6 in 13a.

### 13a. Open questions from rev 8 (the prototype leaves these unsettled)

**Decided 2026-12-13 (owner):**
- An unreviewed employer's own requirement fails the 8.1a eligibility check in a live jurisdiction until counsel approves a review process (C1 default confirmed).
- The Reviewer team role is dropped. Company roles are Admin, Recruiter and Hiring manager.
- Truthboard staff keep the name "operator"; the earlier approved rename to "admin" is cancelled because it would clash with the company Admin role.
- The "Invited" tag on masked profiles shows only once at least 5 people have shared through the invite (small-pool protection). Invite totals are unaffected.
- Truthboard is open in every U.S. state. Only the AI ratings (scores, confidence, meters, enough/not-enough grouping and anything derived from them) are switched on state by state, after counsel's written sign-off for each; Texas is on. Everything else works everywhere. Where ratings are off, recruiters read the evidence by requirement with one plain line saying ratings aren't available there yet (2, 8.1a, 8.5 C10). This replaces "unsigned jurisdictions are refused".
- Employers' own requirements keep their own per-state setting (`ownReqs`: off, review, open), separate from ratings. In the prototype Colorado is `review` so the second demo job stays publishable; counsel confirms the checklist covers Colorado before that ships.

Counsel: judgment calls only (2026-12-13)
The published rules in 8.0-8.3 (NYC LL 144 and DCWP, California FEHA ADS rules, CPPA ADMT rules, EEOC
self-identification practice) are applied as settled and are no longer counsel questions. Counsel is asked only:
- J1. **Deletion versus 4-year retention**: whether a deleted candidate's hiring records may be kept in the restricted
  archive for 4 years (8.3, C11), and what the privacy notice says about it.
- J2. **Final notice wording**: the candidate pre-use notice and the employer posting notice (8.1a, C12).
- J3. **Auditor selection**: who the independent auditor is, how independence is shown, and whether pooled
  multi-employer data serves each employer's audit (8.2).
- J4. **Contract terms**: the duty allocation, restrictions and indemnity in the customer contract (8.0).
- J5. **Colorado status**: where Colorado's AI Act stands and what it needs before ratings can be on there.
- J6. **NYC 10 business days**: verify the notice timing and channels, and whether the runtime gate holds ratings off
  until the period has passed (8.1a).

Open from the ratings-by-state decision
- R1. Counsel confirms the evidence-only view is outside the automated-decision rules, including the AI placing excerpts under requirements (8.1a, C10). If not, fall back to excerpts with no placement.
- R2. Which location decides for remote and multi-state roles, and for a candidate in a different state from the job (8.1a applicability rules).
- R3. Whether the AI-written candidate summary (7.6) and per-source summaries count as ratings. The prototype hides the candidate summary where ratings are off and keeps excerpts only.
- R4. Whether the per-requirement emphasis (weights) means anything where ratings are off. The prototype keeps it in the job editor but hides it from the evidence views.
- R5. The candidate's evidence check against sample roles (5a) isn't tied to any job or state and keeps its ratings in the prototype. Confirm that is acceptable wherever the candidate lives.
- R6. What candidates are told about ratings by state: the invite page and the candidate's preview say ratings aren't used for jobs in that state; confirm the notice and consent text (5) covers both modes.


Limits (no pricing: Truthboard is open-source only, 2b)
1. Settled 2026-12-13: there is no price, plan, billing or Stripe work.
2. Whether the operator-set reveal quota (provisional bounds 0-50 in S5), the new-company ramp and per-recruiter caps
   (6.5) stay as tighter limits under the 100/day safety limit, or are replaced by it.
3. Settled 2026-12-13: there is no free pilot.

Roles
4. **Reviewer**: the prototype offers it in team invites but leaves it out of the permissions matrix; S3 treats
   `viewer` as unable to read candidates. Confirm Reviewer's rights (read evidence? comment? results?).
5. Per-job access for Admins, Recruiters and Reviewers: the prototype's team invite has a "Job access" choice for every
   role, but handoff decision 4 says members see every open job. Only hiring managers are confirmed job-scoped.
6. Can Recruiters or Admins write job requests, or only hiring managers?
7. Naming: the approved rename of platform "operator" to "admin" (after PRs #11-#13) would collide with the company
   **Admin** role. Choose distinct names before that rename.

Invites and sources
8. The review list marks masked candidates who came through the invite with an "Invited" badge. With a small invited
   pool that could help an employer link a masked profile to an applicant it knows. Keep, drop, or suppress for small
   counts?
9. Is a minimum of 3 enough for small-count suppression, and should opened counts be suppressed too?

Hiring managers, comments, interviews
10. What happens to a share when the sharing recruiter leaves the company; can a share be withdrawn?
11. Can comments and interview feedback be edited or deleted after posting, and are edits kept in history?
12. Does interview feedback end (become read-only or hidden) when the reveal it is tied to is revoked (job close,
    block, suspension)? Retention of feedback and comments (8.5 C2-C3).
13. Interview feedback and the ATS: should feedback ever go to the ATS with "Send to my ATS"?
14. Second OK: does a waiting request expire, and is it cancelled automatically when the job closes or the candidate
    blocks the company?

Candidate extras
15. Usability review: who performs the human review of a finding (Truthboard staff, the candidate's chosen reviewer)?
    Are finding texts generated (and vetted) or chosen from fixed templates by Jev? Can a sandboxed browser crawl meet
    the egress rules (11.3, IP pinning)? How long are captured pages kept? Rate and cost limits per candidate.
16. Evidence check: who maintains the sample roles, and its share of the spend caps (11.4).
17. Proof link: should public pages be marked no-index, and are open counts rate-limited against inflation?
18. Should agents (10) get any tool for the rev 8 areas?

## 14. Rev 9 decisions (2026-12-13)

Short sections for owner decisions the earlier sections don't record. Build order and slices are in
`docs/codex-build-plan.md`.

### 14.1 Instance company mode

- An instance is **single company** (the default for a new instance) or **multiple companies**. The operator sets it on
  Operator → Instance; every change is in the operator audit log.
- Single: the first company set up is approved once its domain is verified (no operator review), there is no company
  review queue, a second company can't be set up, and public pages say "This Truthboard is run for [Company]".
- Multiple (a parent with subsidiaries, a staffing agency, a career center, an association): each company is approved
  by the operator before it can publish (6, 6.5).
- Single → multiple is always allowed. Multiple → single is allowed only with one open company or none; nothing is
  removed.
- Operator, system and template pages use operator-neutral wording: "the team that runs this Truthboard", "[Operator
  name]". "Truthboard" names the software.

### 14.2 Platforms and the workspace shell

- Employer workspaces (Admin, Recruiter, Hiring manager) and the operator workspace are **desktop only**; below desktop
  width they say to open Truthboard on a computer. Candidate and public pages are phone-friendly. An employer mobile app
  is later.
- System pages for real cases: access denied, session expired, check your email, account suspended, maintenance.
- Operator Home lists every queue with its open count and the oldest item's age. Admin has a dismissible Getting
  started checklist read from real state.

### 14.3 AI configuration, providers and the audit pause

- **The Agent** is the operator's configuration of the assistants that write: the job description assistant, the
  criteria assistant (rubric levels), evidence gathering, and masking. Each assistant has **locked rules in code** plus
  editable instructions, knowledge, tools, guardrails, model and tests. Edits are a draft; publishing needs every test
  passing and a change note; versions can be compared and rolled back, and a rollback is a new version. "Publish or
  apply changes" is never an allowed tool: a person accepts every suggestion. Evidence gathering reads only links and
  files the candidate supplied, never the open web about a person, respects robots.txt and site terms, and fetches only
  through the egress service (11.3). Masking shows the hidden terms, held items and the exact masked state the judgment
  model sees.
- **The Judgment model** asks typed questions with **no free prompt**. Question sets are versioned; a new version
  publishes only with a change note and a synthetic evaluation set at or above its target. Decision thresholds move only
  within guarded bounds (yes 0.60-0.90, no 0.10-0.40; code defaults 0.7 and 0.3); unsettled is always a gap. Usage
  limits (daily cap, monthly budget) apply.
- **Providers.** TypeSafe System One (Jev, pinned `jev-1.14.0`) is the default. **Google Gemini Decision 1** is a second
  provider: per the owner it takes yes/no, single-select and rubric questions over text, image, video, audio and PDF, up
  to 1,000 questions per request, paid tier only (to be verified in a spike). The questions stay provider-neutral and
  each provider has its own adapter in `packages/judgment`. Each Evaluation records the provider, model, question-set
  version and thresholds (7.3). Both providers receive only the masked state (7.5); no audio, video or raw document is
  sent until a spec revision decides it.
- **Audit pause.** Any model, provider, threshold or question-set change **pauses AI ratings everywhere** until a new
  bias audit is recorded (who audited, when). While paused, every rating surface shows the evidence by requirement, as
  in a ratings-off state (2, AI ratings), and human ratings work as usual. The change notifies every approved company's
  Admins and the candidates whose evidence is shared where ratings are on ("How AI ratings work is changing").
- **AI ratings by state** come from an operator-managed list of states, each change audited, still gated by the pause.
  Unknown or conflicting location fails closed to off.
- **Company Writing style** (tone, words to prefer and avoid, company description, glossary) is for the **job
  description assistant only**. It never reaches evidence gathering, the criteria assistant, the judgment model or any
  candidate view. Person wording and protected-characteristic wording are refused in it.
- **Trend suggestions** in the job description assistant cite an operator-managed source with a review date. Stale or
  retired entries are never suggested, and trend lines state no statistics.
- **Rubric levels.** "Suggest rubric levels" drafts five anchors (0-4) per own requirement that describe evidence, never
  the person, applied only when the recruiter accepts. Changing accepted levels re-evaluates the job's candidates;
  ratings against the old levels aren't shown.

### 14.4 Requests, re-consent and data requests

- A candidate's human review, accommodation or "consider me without AI ratings" request about a job (from Settings →
  Your data, with a job and requirement picker) goes to **that job's employer**. The employer reads the masked evidence
  and records "Reviewed, no change" or "Corrected" (a teammate rating with a reason that replaces the AI rating for that
  requirement on that job). The candidate gets the outcome. The operator sees status and age, never the evidence or the
  candidate's words. Requests not about a job stay with the operator.
- **Re-consent.** The operator publishes policy versions (privacy notice and candidate terms; employer terms). People
  re-accept before continuing; a candidate who hasn't is hidden from employers, with self-access open (5, step 2). A
  Global Privacy Control signal is recorded on the account.
- **Data requests** (access, deletion, correction; from anyone, with an email-code check): 45 days, one 45-day extension
  with a reason, statuses and an assignee. Fulfilment steps: prepare and send the export; run the deletion, showing what
  is removed and what is kept under the 4-year rule (8.3, C11); record a correction. "Ask the company" puts a question in
  the company's Settings → Data requests and the answer returns to the request.

### 14.5 Support and reports

- An operator Support inbox holds every support message, with reply (email), assign and resolve.
- Reports (takedown, accessibility, private information) have actions: hide and restore an excerpt (a hidden excerpt
  leaves every employer view and the candidate sees "Hidden while under review"), notify the candidate with a
  counter-notice form, suspend and lift the candidate's account, and forward an accessibility report to the company as an
  accommodation request. Every step is in the report history and the audit log.
- The operator posts incidents to `#/status` and announces subprocessor changes.

### 14.6 Notifications, email and branding

- A notification centre in every workspace, derived only from what that person can already see; employer-only events
  never reach a candidate.
- Email comes from `[Operator sending domain]`. A company sets a sender name ("<Company> via Truthboard") and a reply-to
  on its verified domain. The invite email is always sent and always carries an unsubscribe line. Team emails about a
  candidate carry the masked number only. A custom company sending domain is later.
- A job may carry an apply link (https only) used in the reveal notice. A candidate can mute a company: its later notices
  stop except reveal notices and data-request replies; muting never hides evidence (9).
- Company branding (logo, accent colour at 4.5:1 against white text) applies to the invite page and emails only, never to
  masked evidence, review, compare or candidate detail.

### 14.7 Accounts, public pages and help

- Employer users have Your account (sign-in methods, passkeys, two-step, sessions, preferences, a security log). Admins
  set a security policy (two-step for everyone who can reveal, session length, sign-in limited to the verified domain),
  export company data (a candidate's identity only for the job they were revealed for) and close the company (14-day
  grace, then the normal close path and the restricted archive).
- Legal pages are split into **This project** (Apache 2.0, the unregistered ™, the project stores no data) and
  **Templates for operators** (privacy notice, terms, employer terms, with bracketed placeholders for the operator and
  their counsel).
- Also: help centre, a your-data walk-through, a self-host guide (no prices), About, What's new, a guided demo on demo
  data, quick search (recruiters find candidates by masked number only; nothing matches a name, score or source), email
  previews, job templates and duplicate job, and human ratings per requirement (rated before seeing the AI rating, never
  combined).

### 14.8 Page enhancements

The High and Medium rows of `docs/page-enhancements.md` are built in the prototype (`enhance.js`, `enhance2.js`). None
sorts or filters by rating, confidence, source or referrer, none offers a bulk reveal or decision, and every reminder is
an in-app item.

### 14.9 Stack and infrastructure

- Backend: Convex. Frontend: Next.js App Router in `apps/web`. Default hosting: Vercel, Convex Cloud and Clerk (3). A
  fully in-house option (Docker for the app, self-hosted open-source Convex) comes late as setup files and is added to the
  self-host guide.
- The whole backend is built and tested against a local Convex deployment and the stand-in identity provider. In the
  final phase the owner connects Convex Cloud, Clerk and Vercel and adds the live keys; builder agents never handle live
  keys.
- **Clerk last.** Authorization uses generic identity claims (user id, company membership, role) and never references
  Clerk. Clerk-specific features (LinkedIn OIDC, organizations and invites, SSO, user-deleted webhooks) sit behind one
  identity adapter with a stand-in until the final phase, which also tests LinkedIn sign-in, invite emails and session
  expiry.
- Backend plumbing the prototype can't show has its own slices: schema, indexes and migrations; scheduled jobs
  (reminders, job auto-close, evidence re-check, the 45-day data-request clock, the 4-year purge); email delivery
  (adapter, bounces, unsubscribe); file storage (size limits, malware scanning, deletion); safe fetching (timeouts,
  robots.txt, allowed hosts); judgment adapters with retries, spend caps and queueing at the cap; the append-only audit
  log; rate limits; observability, backups and operator setup scripts.
- The builders and reviewers are Claude agents. Security-critical pieces (authorization, identity, keys, each judgment
  adapter's egress) need a separate reviewer agent and the owner's sign-off, and every merge goes through
  `scripts/merge.sh` with a person at the terminal.

### 14.9a The judgment model judges content, never the person (owner, 2026-12-13)

The AI judges the message and the content a candidate delivered, never what they look like, how they sound or how old they are. This holds for every judgment provider (Jev, Gemini Decision 1 or any later one).

**May judge:** approved text excerpts (written work, code, transcript text of a talk or video), and images with no person in them (screenshots of code, dashboards, demos with the face-cam cropped). How clearly someone explains something is judged only from their words.

**Never judges or receives:** raw candidate video or audio; images or PDF pages showing a person (PDFs are judged from their text); questions about appearance, voice, accent, tone, enthusiasm, confidence, "presence", age, "culture fit" or any protected characteristic; anything the candidate hasn't approved; any overall score, ranking or comparison between candidates.

**Gatekeeper checks before judging:** "Does this text identify a person?" and "Does this image show a person?" A yes holds the item back; it is never judged and never used as a rating input. Low confidence is unsettled, shown as a gap, never a low rating.

**Transcripts:** Decision models produce no text, so transcripts come from the video's captions or the agent's model; the judgment model rates the transcript. Public video links are shown to people after Interested like the portfolio link; only the model is kept from judging appearance or voice.

**Enforcement:** an input filter in `packages/judgment` rejects disallowed media before any provider call; every question-set version is checked against the never-judges list before it can be published; the Judgment model page shows this list as locked; the bias audit checks it held.

### 14.10 Open questions from rev 9

- ~~Whether either judgment provider ever receives media beyond masked text and still images.~~ Settled in 14.9a: approved text and person-free images only; never candidate video, audio or images of people.
- Whether threshold bounds are shared by both providers, how an instance confirms Gemini's paid tier, and whether
  redaction location (Jev's Box) stays Jev or code whatever the provider.
- Whether a change to an Agent assistant's model (evidence gathering, criteria) also pauses AI ratings; the prototype
  pauses only on Judgment model changes.
- What the operator records when turning AI ratings on for a state, and whether the own-requirements setting (`ownReqs`)
  joins that list.
- The scope and logging of the operator's read of a reported excerpt.
- The email provider, malware scanner and sending-domain setup for self-hosters.
- Whether the guided demo and the design-system page ship in production instances.
