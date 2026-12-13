# Truthboard Plan 1: Gates and Core Domain Library

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stand up the repo foundation and build, test-first, the framework-independent core library that encodes the spec's highest-risk rules (scoring, evidence dating, evaluation validity, receipt approval, compliance gating, authorization, egress safety), while running the two human-gated step-0 tracks (U.S. legal scoping and the video ingestion spike) in parallel.

**Architecture:** A pure TypeScript package `@truthboard/core` with no framework, database or network dependency. Every rule is a deterministic function over plain data, so the app layers built in later plans (Convex, Clerk, Next.js, MCP) call these functions instead of re-implementing rules. Decisions are bound to their subject (candidate, job, activity, artifact version), fail closed, and are tested adversarially, including by a mutation sweep that removes each protection in turn and requires the tests to fail.

**Tech Stack:** TypeScript 7, Vitest 5, Node 24, npm workspaces. Everything is pinned exactly and re-verified at scaffold time (Task 1).

**Spec:** `docs/superpowers/specs/2026-11-05-truthboard-design.md` (rev 7: rev 6, the phased-launch decision and the evidence-not-person revision). Legal research: `docs/compliance/legal-research-2026-11-05.md`. Read both first; this plan cites spec section numbers.

**Revision note:** this plan was revised after Codex plan reviews 1 (16 findings), 2 (10 findings), 3 (6 findings), 4 (5 findings), 5 (7 findings), 6 (5 findings) and 7 (14 findings). It was then revised for the evidence-not-person change (spec rev 7), including the owner's decision to remove ordering by score and any displayed combined score: `overallFit` became `evidenceScore`, the `filter` activity was removed because the product has no filtering, and Task 9 (evidence set, highlights, summary vetting) was added, so the former Task 9 is now Task 10. **Execution note (2026-11-05):** executing this plan task by task, with a Codex review after every fix until CLEAN, found further gaps that were fixed in the repository and are mirrored below: the dependency check now fails on any npm error, validates the outdated report against its exit code and entry shape, and audits every dependency type; pins are checked in every manifest and dependency section; the review wrapper is strict and tested; date entry points reject future and invalid dates, malformed input, unsafe month offsets, non-array or sparse collections, and `receiptDate` takes `now`; publication refuses a duplicate or lower generation (`already_published`, `completeGenerations`), never treats a missing compliance fingerprint as allowed, and lets deletion win over an invalid clock; claim hashing is lossless and receipt revisions assign only three fields; the rules fingerprint is an unambiguous serialization; duplicate video query parameters cannot hide a conflict; summary vetting strips all default-ignorable characters, ignores accents, and covers more categories. The embedded code below is the revised, tested code (480 tests plus 1 CI-only, 214 of 214 mutations caught by real assertion failures).

## Global Constraints

- **U.S. only; full U.S. federal, state and local compliance is a hard mandate** (spec 8.1, 8.1a). No non-U.S. regime is in scope. Counsel sign-off is a launch gate; engineering cannot declare compliance.
- **Phased launch by jurisdiction** (spec 2). A jurisdiction not signed off, a location not resolved, or a prerequisite missing, expired or not yet effective fails closed (spec 8.1a).
- **Dependencies pinned to exact versions**, latest stable verified at scaffold time, never from memory. Node and npm are pinned exactly and checked in CI. `@types/node` follows the pinned Node major, not the newest major. The audit CI gate fails on high or critical findings (spec 11.5).
- **Next.js in this ecosystem has breaking changes:** before any Next.js code in later plans, read `node_modules/next/dist/docs/` (spec 3). This plan writes no Next.js code.
- **Only `approved` Receipts are scored or shown, and approval requires a passed citation validation bound to that receipt's id, version, claim and supporting inputs, plus a first-party-UI confirmation bound to the receipt id, version and redacted view** (spec 4, 10). The `channel` value must be derived by the server from the authenticated session type, never from request input.
- **Identity fields never reach a recruiter or agent without an active, correctly scoped RevealGrant, and compliance decisions are bound to the candidate, job and activity** (spec 6.5, 6.6).
- **The system scores evidence, never people** (spec 1a): no score cutoff, no automatic rejection, nobody hidden from a recruiter, no ordering by any score and no combined score shown (lists use `neutralOrder`). Candidates are grouped only by whether there is enough usable evidence, and product copy never calls a person fit, qualified, recommended or rejected.
- **Tests must not derive expectations from the code under test**, and every independent condition of a rule is tested with the others satisfied.
- **Every task ends with a Codex security/correctness review that must exit 0 (`CLEAN`); every fix is re-reviewed over the cumulative diff** (spec 11.1).
- **Test-first:** no production code without a failing test that demanded it.
- Commit messages are Conventional Commits and carry the attribution trailer the executing session requires.

---

## Parallel human-gated tracks (start immediately; they gate Plan 2's schema, not Plan 1's code)

### Task A1: Compliance register, counsel packet and ongoing-duty controls

**Spec:** 8.1, 8.1a, 12 step 0(a).

**Files:**
- Create: `docs/compliance/register.md`, `docs/compliance/counsel-packet.md`, `docs/compliance/change-log.md`, `docs/compliance/jurisdiction-activation.md`, `docs/compliance/obligations-calendar.md`
- Existing input: `docs/compliance/legal-research-2026-11-05.md`

**Interfaces:**
- Consumes: spec sections 2, 5, 6, 7, 8, and the research note.
- Produces: the register that every later plan must keep current (a feature may not ship if it touches an obligation with no register entry), counsel's written determinations, a recurring legal-change process, and the per-jurisdiction activation checklist that gates opening any state or locality.

- [ ] **Step 1: Create the register skeleton with seed rows**

Create `docs/compliance/register.md`. Every row starts `Open (counsel to determine)`. The seed rows are candidates to be confirmed or struck by counsel, not conclusions; details and sources are in the research note.

```markdown
# Compliance Register

Rule: no feature ships if it touches an obligation that has no row here. Engineering fills the
"Product control" and "Test / evidence" columns; counsel decides "Applies?". Statuses:
Open | Applies | Does not apply | Implemented | Signed off.
Research notes with sources and open verification items: `legal-research-2026-11-05.md`
(not legal advice; counsel determines applicability).

| # | Law / rule | Jurisdiction | Applies? (counsel) | Obligation | Product control | Test / evidence | Owner | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Fair Credit Reporting Act (is the service a consumer reporting agency?) | Federal | | | | | | Open (counsel to determine) |
| 2 | Title VII, ADA, ADEA; EEOC adverse-impact guidance; Uniform Guidelines (29 CFR 1607) | Federal | | | | | | Open (counsel to determine) |
| 3 | EEOC recordkeeping and legal-hold duties (29 CFR 1602.14) | Federal | | | | | | Open (counsel to determine) |
| 4 | NYC Local Law 144 (bias audit, public summary, 10-business-day notice) | NY / NYC | | | | | | Open (counsel to determine) |
| 5 | Illinois HB 3773 (IHRA amendment) and AI Video Interview Act | IL | | | | | | Open (counsel to determine) |
| 6 | Colorado SB 26-189 (automated decision-making technology), effective 2027-01-01 | CO | | | | | | Open (counsel to determine) |
| 7 | California Civil Rights Council ADS rules (4-year retention); CPPA ADMT rules; CCPA/CPRA | CA | | | | | | Open (counsel to determine) |
| 8 | Texas TRAIGA | TX | | | | | | Open (counsel to determine) |
| 9 | Maryland L&E 3-717 (facial recognition in interviews) and other biometric laws | MD, IL, TX, WA, others | | | | | | Open (counsel to determine) |
| 10 | Email and notification rules (CAN-SPAM and state equivalents) | Federal / state | | | | | | Open (counsel to determine) |
| 11 | State data-breach notification laws | All states | | | | | | Open (counsel to determine) |
| 12 | Accessibility (ADA / WCAG) for the web product | Federal | | | | | | Open (counsel to determine) |
| 13 | Terms limiting use to U.S. users and U.S.-located jobs | Federal / state | | | | | | Open (counsel to determine) |
```

- [ ] **Step 2: Create the counsel packet**

Create `docs/compliance/counsel-packet.md`:

```markdown
# Counsel Packet

Send with: the spec (`docs/superpowers/specs/2026-11-05-truthboard-design.md`), `register.md`,
and `legal-research-2026-11-05.md` (our research notes; unverified items are marked).

## Product in one paragraph
A U.S.-only job board. Candidates submit evidence (links, repos, documents) of their AI use. An AI
scores the approved evidence against a job's requirements. Recruiters see identity-masked results
and click Interested to reveal identity; the candidate is notified. A person makes every hiring
decision. Launch is phased by jurisdiction.

## Questions we need written answers to
1. FCRA: does compiling candidate information for employers' hiring decisions make us a consumer
   reporting agency? If so, what must change (disclosures, dispute process, permissible purpose)?
2. Which federal, state and local laws apply, by candidate location, job location and employer
   nexus? Give us applicability rules for remote and multi-location roles and for unknown or
   conflicting locations.
3. Consent: review the onboarding consent text (spec 5, step 2) and the notice and accommodation
   language. Is signup-time consent to identity reveal on Interested sufficient?
4. Bias audit: which laws require an audit, by whom, how often, with what data. Is our
   adverse-impact testing approach (spec 8.2) acceptable, including voluntary self-identification?
5. Retention and legal hold: what records we must keep after a candidate deletes their account,
   for how long, in what custody, by jurisdiction (spec 8.3).
6. Video evidence: any biometric or voice/face issues when we analyze candidate videos?
7. Launch order: which states and localities can open first, and the prerequisites for each,
   including any waiting periods (spec 2, 8.1a).
8. Terms of service and privacy notice requirements for U.S.-only scope.
9. Our exposure as a tool provider (for example, agent-theory liability) and what contract terms
   and insurance you recommend.
10. Scoring, grouping and ordering: the product scores each requirement of a candidate's evidence,
    shows no combined score, lists candidates in a neutral order that is random but fixed per
    recruiter session, and groups them only by whether there is enough usable evidence. Do that
    scoring, grouping or ordering make the product an automated employment decision tool under any
    law that applies (for example NYC Local Law 144)? We assume they do until you say otherwise in
    writing. Tell us what each applicable audit, notice and human-review obligation requires.

## Deliverables we need back (all required before any jurisdiction opens)
- The complete register with "Applies?" decided for every row.
- Approved consent text, candidate notices, accommodation and human-review language.
- The approved bias-audit approach and who performs it.
- The written FCRA determination.
- The retention and legal-hold schedule by jurisdiction.
- The list of jurisdictions cleared to launch, with each one's prerequisites.
- Terms of service and privacy notice.
```

- [ ] **Step 3: Create the ongoing-duty tracker**

Create `docs/compliance/change-log.md`:

```markdown
# Legal Change Log

Owner: (name one person; recorded when counsel is engaged).
Cadence: a review at least every quarter, plus within 5 business days of any new statute,
ordinance, rule, agency guidance or court ruling affecting hiring AI in a launched or planned
jurisdiction. Each change updates `register.md`, the tests, and (if needed) the product BEFORE
the change's effective date.

| Date found | Source | Change | Effective date | Jurisdictions | Register rows touched | Action / evidence | Done |
|---|---|---|---|---|---|---|---|

## Review history
| Review date | Reviewer | Result | Next review due |
|---|---|---|---|
```

- [ ] **Step 4: Create the jurisdiction activation checklist**

Create `docs/compliance/jurisdiction-activation.md`:

```markdown
# Jurisdiction Activation Checklist

A jurisdiction (state or locality) may be added to the `signedOff` set only when EVERY box is
checked and each box links to evidence. Copy the section below once per jurisdiction.

## <jurisdiction key, e.g. US-TX or US-NY-NYC>
- [ ] Counsel's written sign-off for this jurisdiction (link)
- [ ] Every register row that applies here is Implemented, with product control and test linked
- [ ] Required notices and consent text are live; their waiting periods are modeled as prerequisites
- [ ] Required audits or impact assessments are complete and current; expiry dates recorded; the obligation has a row in `obligations-calendar.md` with an owner and renewal lead time
- [ ] Retention and legal-hold schedule for this jurisdiction is configured
- [ ] Compliance tests for this jurisdiction pass in CI
- [ ] Operations: abuse review, support route and incident contacts are in place
- [ ] Activated by (name) on (date); added to the change-log review scope
```

- [ ] **Step 4b: Create the recurring-obligations calendar**

Create `docs/compliance/obligations-calendar.md`:

```markdown
# Recurring Obligations Calendar

Every recurring legal obligation (bias audits, impact assessments, annual notices, record
reviews, certifications) has a row. A lapse must suspend the affected activity automatically:
each obligation is modeled as prerequisite evidence with an `expiresAt` (see `decideEligibility`),
so an unrenewed obligation denies eligibility without anyone remembering to switch it off.

| Obligation | Register row | Jurisdictions | Owner | Cadence | Next due | Renewal lead time | Report / evidence link | Remediation process | On lapse |
|---|---|---|---|---|---|---|---|---|---|
| (example) Independent bias audit | 4 | US-NY-NYC | | annual | | 60 days | | | Eligibility denies via expired prerequisite `bias_audit` |
```

- [ ] **Step 5: Commit**

```bash
git add docs/compliance
git commit -m "docs(compliance): register, counsel packet, change log and activation checklist"
```

- [ ] **Step 6 (human): Engage U.S. employment and privacy counsel**

Owner: Ray. Send the packet. Record the engagement date, counsel's name and the named ongoing owner in `docs/compliance/change-log.md`, set the first quarterly review date, and commit. Plan 2 may not finalize the database schema until counsel has answered questions 1, 2, 5 and 7.

- [ ] **Step 7 (human): Record determinations; completion criteria**

For each answered question, update the register ("Applies?", "Status") and commit. This track is complete only when ALL of these exist and are linked from the register: the complete register, approved consent text and notices, the bias-audit approach, the FCRA determination, the retention and legal-hold schedule, the launch jurisdiction list, and a named owner with a scheduled quarterly review, and a counsel-approved recurring-obligations calendar (`obligations-calendar.md`) covering every audit, assessment and renewal with owners, due dates, renewal lead times, retained reports, remediation and suspension on lapse. Opening any jurisdiction additionally requires its completed activation checklist.

### Task A2: Video ingestion spike (YouTube and Vimeo)

**Spec:** 4a, 12 step 0(b). This is a spike: the output is evidence and a decision, not shipped code.

**Files:**
- Create: `docs/spikes/video-ingestion.md`
- Create (not committed): `spikes/video-ingestion/` scratch project and `spikes/video-ingestion/evidence/`

**Interfaces:**
- Consumes: 3 to 6 test video URLs per host from Ray, covering: public with captions, public without captions, unlisted (Vimeo with privacy hash, YouTube unlisted), and one the owner has since made private.
- Produces: per host and per case, retrieved evidence and a written decision on transcript-only versus audiovisual analysis, recorded in spec 4a and 13.

- [ ] **Step 1: Create a reproducible, uncommitted spike environment**

Run:
```bash
mkdir -p spikes/video-ingestion/evidence
(cd spikes/video-ingestion && npm init -y >/dev/null && npm view ai version)
```
Install the AI SDK at the exact version printed, from inside the spike folder only (`(cd spikes/video-ingestion && npm install ai@<printed version> --save-exact)`); never change the shell's working directory away from the repository root. Then read that version's current documentation before writing any call (APIs change; do not use memory). Record the exact versions of every package and the model identifiers used in the report. Full transcripts and downloaded media stay in `evidence/` (git-ignored, because they are third-party content); only hashes and at most three-line excerpts go in the report.

- [ ] **Step 2: Create the report template**

Create `docs/spikes/video-ingestion.md`:

```markdown
# Video Ingestion Spike

Environment: Node and npm versions, AI SDK version, model identifiers, date run.

Questions, each answered with retrieved evidence (not memory):
1. What public metadata can we read without credentials (title, author, channel URL, publish date)?
2. Can we obtain the channel id needed for "video belongs to the linked channel" (spec 4a)?
3. Did we actually RETRIEVE a transcript or captions? How, and do the host's terms permit it?
4. Can a video-capable model analyze the video? What exactly did it receive (URL or media)?
5. How do private, deleted, age-restricted, no-caption and non-English videos fail?
6. Can we record (a) an artifact-bound hash of the exact media or transcript analyzed, (b) a
   segment/time mapping from each excerpt back to it, and (c) a retention policy? (spec 4a)

## Results
| Host | Case | Metadata fields | Channel id obtained (how) | Transcript retrieved (sha256) | Model input (URL/media) | Segment mapping sample (3 lines) | Failure behavior | Cost per minute |
|---|---|---|---|---|---|---|---|---|

## Terms of service findings
Quote the relevant clauses (automated retrieval of captions; sending video to a third-party model).

## Decision (per host)
- Transcript-only: allowed | not allowed. Evidence:
- Audiovisual: ENABLED only if ALL are shown: exact-media or immutable-handle hash, segment/time
  mapping, defined retention policy, and terms permit it. Otherwise DISABLED.
- Retention policy for any stored media-derived artifact:
- Changes required to spec 4a / 13:
```

- [ ] **Step 3: Probe public metadata (no credentials)**

For each test URL, with `<URL>` set to the canonical URL, run and record the fields in the report:

```bash
curl -s "https://www.youtube.com/oembed?url=<URL>&format=json"
curl -s "https://vimeo.com/api/oembed.json?url=<URL>"
```
Expected: JSON with `title`, `author_name`, `author_url`. Note that oEmbed returns an author URL, not a channel id.

- [ ] **Step 4: Probe channel id access**

With a YouTube Data API key in `YOUTUBE_API_KEY` (Ray creates it in Google Cloud; never commit it):

```bash
curl -s "https://www.googleapis.com/youtube/v3/videos?part=snippet&id=<VIDEO_ID>&key=$YOUTUBE_API_KEY"
```
Expected: `items[0].snippet.channelId`. Record quota and feasibility. For Vimeo, record what the public and authenticated APIs return for the owner id.

- [ ] **Step 5: Actually retrieve transcripts, or prove it is not possible or not permitted**

First read the current YouTube and Vimeo terms and API terms on automated caption retrieval; quote them in the report. If retrieval is permitted, retrieve captions for each applicable test video, save them to `evidence/<host>-<case>.txt`, record `shasum -a 256` of each, and paste three timestamped lines as the segment-mapping sample. If it is not permitted or not possible (for example, captions require the owner's OAuth), record that plainly: that path is "not available" for that host.

- [ ] **Step 6: Probe model access with evidence**

Following the installed SDK's docs, send one public test video to a video-capable model through the AI Gateway. Record: whether the URL was accepted and what the model actually received, the response, latency, and cost per minute. Determine and record whether an artifact-bound hash and a segment/time mapping are achievable. Repeat for the unlisted, private and no-caption cases and record each failure.

- [ ] **Step 7: Decide and update the spec**

Fill in the Decision section using the rule above (audiovisual stays DISABLED unless every condition is demonstrated). Update `docs/superpowers/specs/2026-11-05-truthboard-design.md` sections 4a and 13 to match, then commit and review:

```bash
git rev-parse HEAD > .git/task-base-a2
git add docs/spikes docs/superpowers/specs
git commit -m "docs(spike): video ingestion findings and spec 4a update"
scripts/codex-review.sh "spec change after video spike: consistency with sections 4a, 7, 8" "$(cat .git/task-base-a2)"
```
Expected: exit code 0 (`CLEAN`). Fix, commit and rerun until it is. (Run this after Task 1 has created the script.)

---

## Core library tasks

### Task 1: Repo foundation, exact toolchain pins, CI and review scripts

**Spec:** 3, 11.1, 11.5.

**Files:**
- Create: `package.json`, `.nvmrc`, `.gitignore`
- Create: `packages/core/package.json`, `packages/core/tsconfig.json`, `packages/core/vitest.config.ts`
- Create: `packages/core/test/toolchain.test.ts`, `packages/core/test/scripts.test.ts`
- Create: `scripts/check-deps.sh`, `scripts/codex-review.sh`
- Create: `.github/workflows/ci.yml`, `.github/dependabot.yml`

**Interfaces:**
- Consumes: nothing.
- Produces: `npm test`, `npm run typecheck`, `npm run deps:check` at the repo root (the mutation sweep is wired in by Task 10, when its script exists); `scripts/codex-review.sh "<focus>" <base-sha>` used by every later task (exit 0 only on `CLEAN`).

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t1` (in a git worktree `.git` is a file, so use `git rev-parse HEAD > "$(git rev-parse --git-dir)/task-base-t1"`, and likewise for every later `task-base` file)

- [ ] **Step 1: Verify the latest stable versions and the runtime (never trust the pins below blindly)**

Run:
```bash
node -v && npm -v
for p in vitest typescript; do echo -n "$p "; npm view $p version; done
npm view @types/node@24 version | tail -1
```
Expected when this plan was written: Node `v24.22.1`, npm `11.19.1`, `vitest 5.1.0`, `typescript 7.0.2`, `@types/node@24` latest `24.19.2`. If your Node or npm differs, install the pinned versions (for example `nvm install 24.22.1 && npm install -g npm@11.19.1`) or, if newer stable versions now exist, choose them deliberately and replace the pins in `.nvmrc`, `package.json` (`engines`, `packageManager`) and `packages/core/package.json` consistently, then confirm Tasks 2 to 9 still pass. Keep `@types/node` on the same major as Node.

- [ ] **Step 2: Write the failing toolchain test**

Create `packages/core/test/toolchain.test.ts`:


```ts
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const here = (rel: string) => new URL(rel, import.meta.url);
const read = (rel: string) => readFileSync(here(rel), "utf8");
const EXACT = /^\d+\.\d+\.\d+$/;
const SECTIONS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;

type Manifest = Partial<Record<(typeof SECTIONS)[number], Record<string, string>>>;

/** Every dependency, in any section, whose version is not an exact x.y.z. */
function unpinned(m: Manifest): string[] {
  return SECTIONS.flatMap((section) =>
    Object.entries(m[section] ?? {})
      .filter(([, version]) => !EXACT.test(version))
      .map(([name, version]) => `${section}:${name}@${version}`),
  );
}

/** Names listed in more than one dependency section, which would let one entry hide another. */
function duplicates(m: Manifest): string[] {
  const seen = new Map<string, number>();
  for (const section of SECTIONS) for (const name of Object.keys(m[section] ?? {})) seen.set(name, (seen.get(name) ?? 0) + 1);
  return [...seen].filter(([, n]) => n > 1).map(([name]) => name);
}

function workspaceManifests(): { path: string; json: Manifest }[] {
  const out = [{ path: "package.json", json: JSON.parse(read("../../../package.json")) as Manifest }];
  for (const dir of readdirSync(here("../.."))) {
    out.push({ path: `packages/${dir}/package.json`, json: JSON.parse(read(`../../${dir}/package.json`)) as Manifest });
  }
  return out;
}

describe("the pin checker itself", () => {
  it("accepts exact versions in every section", () => {
    expect(unpinned({ dependencies: { a: "1.2.3" }, devDependencies: { b: "10.0.0" }, optionalDependencies: { c: "0.0.1" }, peerDependencies: { d: "2.0.0" } })).toEqual([]);
  });
  it("rejects a range in each section on its own", () => {
    for (const section of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const) {
      expect(unpinned({ [section]: { x: "^1.2.3" } }), section).toEqual([`${section}:x@^1.2.3`]);
    }
  });
  it("rejects every kind of non-exact specifier", () => {
    for (const v of ["^1.0.0", "~1.0.0", ">=1.0.0", "1.x", "1", "1.2", "*", "latest", "next", "workspace:*", "file:../x", "npm:y@1.0.0", "1.2.3-beta.1", "git+https://x/y.git", ""]) {
      expect(unpinned({ dependencies: { x: v } }), v).toHaveLength(1);
    }
  });
  it("finds a name listed in two sections", () => {
    expect(duplicates({ dependencies: { a: "1.0.0" }, devDependencies: { a: "1.0.0", b: "1.0.0" } })).toEqual(["a"]);
    expect(duplicates({ dependencies: { a: "1.0.0" }, devDependencies: { b: "1.0.0" } })).toEqual([]);
  });
});

describe("toolchain", () => {
  const nvmrc = read("../../../.nvmrc").trim();
  const root = JSON.parse(read("../../../package.json"));
  const core = JSON.parse(read("../package.json"));

  it("checks exactly the dependency sections a package manager installs", () => {
    expect([...SECTIONS]).toEqual(["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]);
  });

  it("finds the root manifest and every workspace manifest", () => {
    const paths = workspaceManifests().map((m) => m.path);
    expect(paths).toContain("package.json");
    expect(paths).toContain("packages/core/package.json");
  });

  it("pins every dependency in every manifest to an exact version, with no duplicates", () => {
    let total = 0;
    for (const { path, json } of workspaceManifests()) {
      expect(unpinned(json), path).toEqual([]);
      expect(duplicates(json), path).toEqual([]);
      total += SECTIONS.reduce((n, s) => n + Object.keys(json[s] ?? {}).length, 0);
    }
    expect(total).toBeGreaterThan(0);
  });

  it("pins Node and npm to exact, mutually consistent versions", () => {
    expect(nvmrc).toMatch(EXACT);
    expect(root.engines.node).toBe(nvmrc);
    expect(root.engines.npm).toMatch(EXACT);
    expect(root.packageManager).toBe(`npm@${root.engines.npm}`);
  });

  it("aligns @types/node with the pinned Node major", () => {
    const nodeMajor = nvmrc.split(".")[0];
    expect(core.devDependencies["@types/node"].split(".")[0]).toBe(nodeMajor);
  });

  it.skipIf(!process.env.CI)("runs on exactly the pinned Node version in CI", () => {
    expect(process.versions.node).toBe(nvmrc);
  });
});
```

- [ ] **Step 3: Create the root and package files**

Create `package.json`:


```json
{
  "name": "truthboard",
  "private": true,
  "packageManager": "npm@11.19.1",
  "engines": {
    "node": "24.22.1",
    "npm": "11.19.1"
  },
  "workspaces": [
    "packages/*"
  ],
  "scripts": {
    "test": "npm test --workspaces --if-present",
    "typecheck": "npm run typecheck --workspaces --if-present",
    "deps:check": "bash scripts/check-deps.sh"
  }
}
```

Create `.nvmrc`:

```text
24.22.1
```

Create `.gitignore`:

```
node_modules
dist
coverage
.vercel
.DS_Store
.env
.env.*
!.env.example
spikes/**/evidence/
spikes/**/node_modules/
.vitest
```

Create `packages/core/package.json`:


```json
{
  "name": "@truthboard/core",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "main": "src/index.ts",
  "scripts": {
    "test": "vitest run",
    "typecheck": "tsc --noEmit"
  },
  "devDependencies": {
    "@types/node": "24.19.2",
    "typescript": "7.0.2",
    "vitest": "5.1.0"
  }
}
```

Create `packages/core/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node"]
  },
  "include": ["src", "test"]
}
```

Create `packages/core/vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["test/**/*.test.ts"] },
});
```

- [ ] **Step 4: Install and run the toolchain test**

Run: `npm install && npm test --workspace @truthboard/core`
Expected: `9 passed | 1 skipped` (the CI-only runtime check is skipped locally). Prove it bites: change `"vitest": "5.1.0"` to `"^5.1.0"` in `packages/core/package.json`, run the test, expect FAIL, restore the exact pin. Then run `CI=1 npm test --workspace @truthboard/core` and expect `10 passed` (this fails if your Node is not the pinned version, which is intended).

- [ ] **Step 5: Create the dependency and review scripts**

Create `scripts/check-deps.sh`:


```bash
#!/usr/bin/env bash
set -euo pipefail
echo "== runtime versions"
expected_node="v$(cat .nvmrc)"
[ "$(node -v)" = "$expected_node" ] || { echo "node $(node -v) != $expected_node" >&2; exit 1; }
expected_npm="$(node -p "require('./package.json').engines.npm")"
[ "$(npm -v)" = "$expected_npm" ] || { echo "npm $(npm -v) != $expected_npm" >&2; exit 1; }
echo "== npm audit (fails on high or critical)"
# Include every dependency type explicitly: NODE_ENV=production or an inherited omit setting would otherwise
# make npm skip development dependencies and report a clean audit. An include wins over an omit.
npm audit --audit-level=high --include=prod --include=dev --include=optional --include=peer
echo "== npm outdated (listed for action; an execution error fails the check)"
report="$(mktemp)"
trap 'rm -f "$report"' EXIT
rc=0
npm outdated --json >"$report" || rc=$?
# npm outdated exits 0 when nothing is outdated and 1 when something is (a valid report). Anything else
# is an error, and so is output that is not a JSON object or that carries an error.
if [ "$rc" -ne 0 ] && [ "$rc" -ne 1 ]; then
  echo "npm outdated failed with exit ${rc}" >&2
  exit 1
fi
node -e '
const text = require("node:fs").readFileSync(process.argv[1], "utf8").trim();
const code = Number(process.argv[2]);
const report = text === "" ? {} : JSON.parse(text);
const isObject = report !== null && typeof report === "object" && !Array.isArray(report);
if (!isObject || "error" in report) process.exit(1);
const entries = Object.entries(report);
// Exit 0 means nothing is outdated, so there must be no entries; exit 1 means something is, so there must be at least one.
if ((code === 0) !== (entries.length === 0)) process.exit(1);
// npm emits an array of objects when one dependency is outdated in several workspaces.
const rows = [];
for (const [name, v] of entries) {
  const list = Array.isArray(v) ? v : [v];
  if (list.length === 0) process.exit(1);
  for (const row of list) {
    if (row === null || typeof row !== "object" || typeof row.wanted !== "string" || typeof row.latest !== "string") process.exit(1);
    rows.push(`${name} current=${row.current} wanted=${row.wanted} latest=${row.latest}`);
  }
}
for (const line of rows) console.log(line);
' "$report" "$rc" || { echo "npm outdated did not produce a valid report" >&2; exit 1; }
```

Create `scripts/codex-review.sh`:

```bash
#!/usr/bin/env bash
# Usage: scripts/codex-review.sh "<focus>" <base-sha>
# Asks Codex (read-only) to review `git diff <base-sha>..HEAD`.
# Exit 0: Codex's first line is CLEAN.  Exit 1: findings.  Exit 2: the review itself failed.
set -uo pipefail
usage() { echo "usage: codex-review.sh \"<focus>\" <base-sha>" >&2; exit 2; }
[ "$#" -eq 2 ] && [ -n "$1" ] && [ -n "$2" ] || usage
focus="$1"
base="$2"
git rev-parse --verify --quiet "${base}^{commit}" >/dev/null || { echo "bad base: ${base}" >&2; exit 2; }
out="$(mktemp -t codex-review-out.XXXXXX)"
log="$(mktemp -t codex-review-log.XXXXXX)"
prompt="You are a skeptical senior security and correctness reviewer. Review the changes in \`git diff ${base}..HEAD\` of this repository against docs/superpowers/specs/2026-11-05-truthboard-design.md. Focus: ${focus}. U.S.-only; full U.S. compliance is a hard mandate. Check for: security holes, rule violations against the spec, missing or weak tests (tests that would still pass if the rule were removed, or that derive their expectations from the code under test), edge cases, and type or logic errors. If you find nothing actionable, reply with the single word CLEAN as the first line. Otherwise list findings ranked by severity with file and line and a concrete fix. Do not modify files."
runner=(codex exec -s read-only -o "$out" "$prompt")
if command -v timeout >/dev/null 2>&1; then runner=(timeout 900 "${runner[@]}"); fi
# stdin MUST be closed or codex exec waits for input forever.
"${runner[@]}" </dev/null >"$log" 2>&1
status=$?
if [ "$status" -ne 0 ] || [ ! -s "$out" ]; then
  echo "REVIEW FAILED (exit ${status}); diagnostics: ${log}" >&2
  exit 2
fi
cat "$out"
first="$(head -n1 "$out" | sed 's/[[:space:]]*$//')"
[ "$first" = "CLEAN" ]
```

Run: `chmod +x scripts/check-deps.sh scripts/codex-review.sh && bash -n scripts/codex-review.sh && bash scripts/check-deps.sh`
Expected: `found 0 vulnerabilities`; `npm outdated` may list `@types/node` with a newer MAJOR, which is intentional (it follows the Node major). Update any other direct dependency it lists (exact pin), rerun `npm install` and the tests.

Prove both scripts with tests before trusting them. `scripts.test.ts` runs `check-deps.sh` against a fake `npm` (exact `audit`, `outdated --json` and version invocations; `NODE_ENV=production` and `npm_config_omit` cannot skip dependency types; an outdated report must agree with npm's exit code and entry shape, including the array form npm emits for several workspaces) and runs `codex-review.sh` against a fake `codex` (exact `exec -s read-only -o <file> <prompt>` invocation, exit 0 only for a first line that is exactly `CLEAN`, exit 1 for findings or a malformed `CLEAN`, exit 2 for tool failure, empty output, bad arguments or an unknown base, and codex always run with stdin closed). It needs `python3` for the stdin probe. Create `packages/core/test/scripts.test.ts`:


```ts
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
const nvmrc = readFileSync(join(repo, ".nvmrc"), "utf8").trim();
const pinnedNpm = (JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { engines: { npm: string } }).engines.npm;
const runtimeMatches = process.versions.node === nvmrc;

function stubDir(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "tb-stub-"));
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(dir, name), 0o755);
  }
  return dir;
}

function run(cmd: string, args: string[], cwd: string, stubs: string, env: Record<string, string> = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: { ...process.env, PATH: `${stubs}:${process.env.PATH}`, ...env } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

// A fake npm: `-v` reports FAKE_NPM_V, `audit` exits FAKE_AUDIT_RC, `outdated` prints FAKE_OUTDATED_OUT and exits FAKE_OUTDATED_RC.
const fakeNpm = `
case "$1" in
  -v) [ "$#" -eq 1 ] || exit 98; echo "\${FAKE_NPM_V}";;
  audit)
    [ "$*" = "audit --audit-level=high --include=prod --include=dev --include=optional --include=peer" ] || { echo "unexpected audit arguments: $*" >&2; exit 98; }
    # npm's effective omit list comes from NODE_ENV and npm_config_omit; an include on the command line wins over it.
    omitted="\${npm_config_omit:-}"; [ "\${NODE_ENV:-}" = production ] && omitted="$omitted,dev"
    for type in prod dev optional peer; do
      case " $* " in *" --include=$type "*) ;; *) case ",$omitted," in *",$type,"*) echo "audit would skip $type dependencies" >&2; exit 97;; esac;; esac
    done
    [ -z "\${FAKE_AUDIT_LOG:-}" ] || echo "$*" >> "$FAKE_AUDIT_LOG"; exit "\${FAKE_AUDIT_RC:-0}";;
  outdated) [ "$*" = "outdated --json" ] || { echo "unexpected outdated arguments: $*" >&2; exit 98; }; printf '%s' "\${FAKE_OUTDATED_OUT:-}"; exit "\${FAKE_OUTDATED_RC:-0}";;
  *) exit 99;;
esac`;

describe.skipIf(!runtimeMatches)("scripts/check-deps.sh", () => {
  const stubs = stubDir({ npm: fakeNpm });
  const check = (env: Record<string, string>) => run("bash", ["scripts/check-deps.sh"], repo, stubs, { FAKE_NPM_V: pinnedNpm, ...env });

  it("passes when nothing is outdated", () => {
    expect(check({}).status).toBe(0);
  });
  it("passes and lists a valid outdated report (npm exits 1 for that)", () => {
    const r = check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: '{"left-pad":{"current":"1.0.0","wanted":"1.0.0","latest":"2.0.0"}}' });
    expect(r.status).toBe(0);
    expect(r.out).toContain("left-pad current=1.0.0 wanted=1.0.0 latest=2.0.0");
  });
  it("passes a report where one dependency is outdated in several workspaces (npm emits an array)", () => {
    const row = '{"current":"1.0.0","wanted":"1.0.0","latest":"2.0.0","dependent":"a"}';
    const r = check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: `{"pkg":[${row},${row.replace('"a"', '"b"')}]}` });
    expect(r.status).toBe(0);
    expect(r.out.match(/pkg current=1.0.0 wanted=1.0.0 latest=2.0.0/g)).toHaveLength(2);
  });
  it("fails on an empty array or an array with a malformed entry", () => {
    expect(check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: '{"pkg":[]}' }).status).toBe(1);
    expect(check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: '{"pkg":[{"wanted":"1.0.0","latest":"2.0.0"},{"wanted":"1.0.0"}]}' }).status).toBe(1);
    expect(check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: '{"pkg":[null]}' }).status).toBe(1);
  });
  it("fails when npm outdated itself fails", () => {
    const r = check({ FAKE_OUTDATED_RC: "42" });
    expect(r.status).toBe(1);
    expect(r.out).toContain("npm outdated failed with exit 42");
  });
  it("passes when npm outdated exits 0 with an explicitly empty report", () => {
    expect(check({ FAKE_OUTDATED_RC: "0", FAKE_OUTDATED_OUT: "{}" }).status).toBe(0);
  });
  it("fails when npm outdated exits 1 without a valid, non-empty report", () => {
    const bad = ["", "{}", "[]", "null", "not json", '{"error":{"code":"ENOTFOUND"}}', '{"pkg":42}', '{"pkg":null}', '{"pkg":{}}', '{"pkg":{"wanted":"1.0.0"}}', '{"pkg":{"latest":"2.0.0"}}', '{"pkg":{"wanted":1,"latest":"2.0.0"}}'];
    for (const out of bad) expect(check({ FAKE_OUTDATED_RC: "1", FAKE_OUTDATED_OUT: out }).status, JSON.stringify(out)).toBe(1);
  });
  it("fails when the exit code and the report disagree", () => {
    const entry = '{"pkg":{"current":"1.0.0","wanted":"1.0.0","latest":"2.0.0"}}';
    expect(check({ FAKE_OUTDATED_RC: "0", FAKE_OUTDATED_OUT: entry }).status).toBe(1);
  });
  it("runs npm audit once at the high threshold, including every dependency type", () => {
    const log = join(mkdtempSync(join(tmpdir(), "tb-audit-")), "calls.txt");
    expect(check({ FAKE_AUDIT_LOG: log }).status).toBe(0);
    expect(readFileSync(log, "utf8")).toBe("audit --audit-level=high --include=prod --include=dev --include=optional --include=peer\n");
  });
  it("audits development and optional dependencies even when the environment asks npm to omit them", () => {
    expect(check({ NODE_ENV: "production" }).status).toBe(0);
    expect(check({ npm_config_omit: "dev" }).status).toBe(0);
    expect(check({ npm_config_omit: "dev,optional,peer", NODE_ENV: "production" }).status).toBe(0);
  });
  it("fails when the audit finds a problem", () => {
    expect(check({ FAKE_AUDIT_RC: "1" }).status).not.toBe(0);
  });
  it("fails on the wrong npm version", () => {
    const r = check({ FAKE_NPM_V: "1.0.0" });
    expect(r.status).toBe(1);
    expect(r.out).toContain("!= " + pinnedNpm);
  });
});

describe("scripts/codex-review.sh", () => {
  const work = mkdtempSync(join(tmpdir(), "tb-git-"));
  const git = (...a: string[]) => spawnSync("git", a, { cwd: work, encoding: "utf8" });
  git("init", "-q");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
  const base = git("rev-parse", "HEAD").stdout.trim();
  const script = join(repo, "scripts/codex-review.sh");
  // A fake codex: finds `-o <file>` and runs BODY. `read -t` returns 1 on EOF, so a closed stdin is provable.
  // The stub insists on the exact read-only invocation `codex exec -s read-only -o <file> <prompt>`; any other
  // shape (a different sandbox, a missing flag, no prompt) writes a non-CLEAN result and so fails every clean-path test.
  const guard = [
    'args=("$@"); out="${args[4]:-}"; prompt="${args[5]:-}"',
    'if [ "${args[0]:-}" != exec ] || [ "${args[1]:-}" != -s ] || [ "${args[2]:-}" != read-only ] || [ "${args[3]:-}" != -o ] || [ -z "$out" ] || [ -z "$prompt" ] || [ "${#args[@]}" -ne 6 ]; then',
    '  [ -n "$out" ] && echo "BAD CODEX ARGS: $*" > "$out"; exit 0',
    "fi",
  ].join("\n");
  const codexStub = (body: string) => stubDir({ codex: `${guard}\n${body}` });
  const review = (body: string, args: string[] = ["focus", base]) => run("bash", [script, ...args], work, codexStub(body));
  // If argument validation were missing, this stub would report CLEAN (exit 0), so only validation can produce exit 2.
  const ok = 'echo CLEAN > "$out"';

  it("exits 0 only when the first line is exactly CLEAN", () => {
    expect(review('echo CLEAN > "$out"').status).toBe(0);
    expect(review('printf "CLEAN  \\r\\nsome notes\\n" > "$out"').status).toBe(0);
  });
  it("exits 1 for findings and for a malformed CLEAN", () => {
    expect(review('printf "1. P1 bug\\n" > "$out"').status).toBe(1);
    expect(review('echo "C L E A N" > "$out"').status).toBe(1);
    expect(review('echo "clean" > "$out"').status).toBe(1);
    expect(review('echo "NOT CLEAN" > "$out"').status).toBe(1);
    expect(review('printf "\\nCLEAN\\n" > "$out"').status).toBe(1);
  });
  it("invokes codex read-only, with the diff range and the spec in the prompt", () => {
    const rec = join(mkdtempSync(join(tmpdir(), "tb-rec-")), "args.txt");
    const r = review(`printf '%s\\n' "$@" > ${JSON.stringify(rec)}; echo CLEAN > "$out"`);
    expect(r.status).toBe(0);
    const args = readFileSync(rec, "utf8").split("\n");
    expect(args.slice(0, 4)).toEqual(["exec", "-s", "read-only", "-o"]);
    const prompt = args.slice(5).join("\n");
    expect(prompt).toContain(`git diff ${base}..HEAD`);
    expect(prompt).toContain("docs/superpowers/specs/2026-11-05-truthboard-design.md");
    expect(prompt).toContain("Focus: focus.");
    expect(prompt).toContain("Do not modify files.");
  });
  it("exits 2 when codex fails or writes nothing", () => {
    expect(review("exit 3").status).toBe(2);
    expect(review(': > "$out"').status).toBe(2);
  });
  it("exits 2 for missing, extra or empty arguments and an unknown base", () => {
    expect(review(ok, []).status).toBe(2);
    expect(review(ok, ["focus"]).status).toBe(2);
    expect(review(ok, ["focus", base, "extra"]).status).toBe(2);
    expect(review(ok, ["", base]).status).toBe(2);
    expect(review(ok, ["focus", ""]).status).toBe(2);
    expect(review(ok, ["focus", "0000000000000000000000000000000000000000"]).status).toBe(2);
    expect(review(ok).status).toBe(0);
  });
  it("runs codex with stdin closed even when the caller's stdin is open and silent", async () => {
    // The parent keeps the write end of the child's stdin pipe open and never writes, so only the script's own </dev/null closes it.
    // select() reports readable on EOF or data and blocks on an open, silent pipe; reading one byte then tells EOF from data.
    const body = [
      "python3 -c \"$(cat <<'PY'",
      "import sys,select",
      "r,_,_=select.select([sys.stdin],[],[],2)",
      "sys.exit(0 if r and sys.stdin.read(1)=='' else 1)",
      "PY",
      ')"',
      "rc=$?",
      'if [ "$rc" -eq 0 ]; then echo CLEAN > "$out"; else echo "stdin was not closed (rc=$rc)" > "$out"; fi',
    ].join("\n");
    const child = spawn("bash", [script, "focus", base], { cwd: work, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, PATH: `${codexStub(body)}:${process.env.PATH}` } });
    const status = await new Promise<number | null>((resolve) => child.on("close", resolve));
    child.stdin.destroy();
    expect(status).toBe(0);
  }, 15000);
});
```

Run: `CI=1 npm test --workspace @truthboard/core -- scripts.test.ts`
Expected: `18 passed` on the pinned Node (the dependency-check cases are skipped on any other Node version). Then break each protection once to prove the tests bite, for example change `--audit-level=high` to `--audit-level=critical` in `check-deps.sh`, remove `-s read-only` or `</dev/null` from `codex-review.sh`, and confirm a test fails each time.

- [ ] **Step 6: Create CI and Dependabot with verified action versions**

Run:
```bash
CHECKOUT=$(gh api repos/actions/checkout/releases/latest --jq .tag_name)
SETUP_NODE=$(gh api repos/actions/setup-node/releases/latest --jq .tag_name)
NPM_V=$(node -p "require('./package.json').engines.npm")
echo "$CHECKOUT $SETUP_NODE $NPM_V"
mkdir -p .github/workflows
cat > .github/workflows/ci.yml <<EOF
name: ci
on:
  push:
    branches: [main]
  pull_request:
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@${CHECKOUT}
      - uses: actions/setup-node@${SETUP_NODE}
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm install -g npm@${NPM_V}
      - run: npm ci
      - run: npm run typecheck
      - run: npm test
      - run: bash scripts/check-deps.sh
EOF
cat > .github/dependabot.yml <<'EOF'
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule:
      interval: weekly
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
EOF
```
Expected: the echo prints two exact action tags and the npm version, and `ci.yml` contains them. GitHub sets `CI=true`, so the runtime-version test runs in CI.

- [ ] **Step 7: Verify everything and commit**

Run: `npm run typecheck && npm test && bash scripts/check-deps.sh`
Expected: typecheck silent; tests pass; `found 0 vulnerabilities`.

```bash
git add -A
git commit -m "chore: repo foundation, exact toolchain pins, CI, dependency and review scripts"
```


- [ ] **Step: Codex review (loop until clean)**

Run: `scripts/codex-review.sh "repo foundation: script safety (no secrets, stdin closed, exit codes honest), CI correctness, exact version pinning of Node, npm and packages" "$(cat .git/task-base-t1)"`
Expected: exit code 0 and first line `CLEAN`. Exit 1 means findings: fix every one (or write down in the commit message why a finding is wrong), commit, and rerun the SAME command. It reviews the cumulative diff since the task began, so each rerun covers the original work plus all fixes. Exit 2 means the review itself failed (read the diagnostics path it prints); fix the cause and rerun. A task is not done until this exits 0.

- [ ] **Step (human, before any deploy): enable secret scanning**

When the GitHub repository exists, enable secret scanning and push protection and require the `ci` check on `main`. Record the date in `docs/compliance/register.md` under "Engineering controls". Not required for local development.


### Task 2: Scoring: bounded weights, evidence score, confidence

**Spec:** 7.2 (scale, bounds, aggregation, confidence), 6a (company-defined dimensions), 1a (the score rates evidence, never people)

**Files:**
- Create: `packages/core/src/scoring.ts`
- Create: `packages/core/test/scoring.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `CORE_DIMENSION_IDS`, `CORE_DIMENSIONS`, `BOUNDS`, `buildDimensionSet(custom)`, `normalizeWeights(proposed, custom?): NormalizeResult`, `evidenceScore(weights, scores): number` (internal only, for impact testing; never displayed or used to order, group or hide) (rejects stored weights that violate the policy bounds), `confidence(receipts): Confidence`. The four core dimensions are built internally and cannot be omitted or relabelled; company-defined ids must be `custom_*`. Later plans call these for every job and evaluation.

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t2`

- [ ] **Step 1: Write the failing test(s)**

Create `packages/core/test/scoring.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  BOUNDS,
  CORE_DIMENSION_IDS,
  buildDimensionSet,
  confidence,
  normalizeWeights,
  evidenceScore,
} from "../src/scoring";

const sum = (o: Record<string, number>) => Object.values(o).reduce((s, x) => s + x, 0);
const equalCore = { ai_tool_depth: 0.25, shipped_work: 0.25, ai_judgment: 0.25, recency: 0.25 };
const c = (id: string) => ({ id: `custom_${id}` });

describe("buildDimensionSet", () => {
  it("always contains the four core dimensions, tagged core", () => {
    const r = buildDimensionSet([]);
    expect(r.ok && r.dims.map((d) => `${d.id}:${d.kind}`)).toEqual(
      CORE_DIMENSION_IDS.map((id) => `${id}:core`),
    );
  });
  it("tags company-defined dimensions custom and namespaces them", () => {
    const r = buildDimensionSet([c("regulated_data")]);
    expect(r.ok && r.dims.at(-1)).toEqual({ id: "custom_regulated_data", kind: "custom" });
  });
  it("rejects ids that could collide with core ids or object internals", () => {
    for (const id of ["__proto__", "constructor", "ai_judgment", "recency", "Custom_x", "custom_", "custom_A", "x".repeat(60)]) {
      expect(buildDimensionSet([{ id }]), id).toEqual({ ok: false, reason: `invalid_custom_id:${id}` });
    }
  });
  it("rejects duplicate custom ids", () => {
    expect(buildDimensionSet([c("a"), c("a")])).toEqual({ ok: false, reason: "duplicate_dimension:custom_a" });
  });
});

describe("normalizeWeights", () => {
  it("keeps already-valid weights unchanged", () => {
    const r = normalizeWeights(equalCore);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adjusted).toBe(false);
    expect(r.weights.shipped_work).toBeCloseTo(0.25, 6);
  });

  it("leaves an already-valid ASYMMETRIC profile exactly unchanged", () => {
    const r = normalizeWeights({ ai_tool_depth: 0.4, shipped_work: 0.3, ai_judgment: 0.2, recency: 0.1 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adjusted).toBe(false);
    expect(r.weights.ai_tool_depth).toBeCloseTo(0.4, 9);
    expect(r.weights.shipped_work).toBeCloseTo(0.3, 9);
    expect(r.weights.ai_judgment).toBeCloseTo(0.2, 9);
    expect(r.weights.recency).toBeCloseTo(0.1, 9);
  });
  it("projects onto the bounds with independently computed results", () => {
    // lambda = 0 already gives [0.5, 0.3, 0.1, 0.1] (sum 1)
    const a = normalizeWeights({ ai_tool_depth: 0.6, shipped_work: 0.3, ai_judgment: 0.05, recency: 0.05 });
    expect(a.ok && [a.weights.ai_tool_depth, a.weights.shipped_work, a.weights.ai_judgment, a.weights.recency]).toEqual([0.5, 0.3, 0.1, 0.1].map((x) => expect.closeTo(x, 9)));
    // [0.45, 0.35, 0.15, 0.05]: lambda = 1/60 shifts the three free weights; recency clamps at 0.1
    const b = normalizeWeights({ ai_tool_depth: 0.45, shipped_work: 0.35, ai_judgment: 0.15, recency: 0.05 });
    expect(b.ok && [b.weights.ai_tool_depth, b.weights.shipped_work, b.weights.ai_judgment, b.weights.recency]).toEqual(
      [0.45 - 1 / 60, 0.35 - 1 / 60, 0.15 - 1 / 60, 0.1].map((x) => expect.closeTo(x, 9)),
    );
  });
  it("always returns all four core dimensions, even if only some are proposed", () => {
    const r = normalizeWeights({ ai_tool_depth: 0.5, shipped_work: 0.5 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.weights).sort()).toEqual([...CORE_DIMENSION_IDS].sort());
    expect(r.weights.recency).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(r.weights.ai_judgment).toBeGreaterThanOrEqual(0.1 - 1e-9);
    expect(sum(r.weights)).toBeCloseTo(1, 9);
  });

  it("clamps a dominating core dimension to the 50% cap", () => {
    const r = normalizeWeights({ ai_tool_depth: 0.9, shipped_work: 0.05, ai_judgment: 0.03, recency: 0.02 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adjusted).toBe(true);
    expect(r.weights.ai_tool_depth).toBeCloseTo(0.5, 6);
    expect(sum(r.weights)).toBeCloseTo(1, 9);
    for (const w of Object.values(r.weights)) expect(w).toBeGreaterThanOrEqual(BOUNDS.core.min - 1e-9);
  });

  it("rescales weights given as percentages and reports it as adjusted", () => {
    const r = normalizeWeights({ ai_tool_depth: 25, shipped_work: 25, ai_judgment: 25, recency: 25 });
    expect(r.ok && sum(r.weights)).toBeCloseTo(1, 9);
    expect(r.ok && r.adjusted).toBe(true);
  });

  it("caps ONE dominating custom dimension at its own 20% maximum, below the 30% group cap", () => {
    const r = normalizeWeights({ ...equalCore, custom_a: 5 }, [c("a")]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.weights.custom_a).toBeLessThanOrEqual(BOUNDS.custom.max + 1e-9);
    expect(r.weights.custom_a).toBeCloseTo(0.2, 6);
  });

  it("caps all custom dimensions together at 30%, each within 5%-20%", () => {
    const customs = [c("a"), c("b"), c("c")];
    const r = normalizeWeights({ ...equalCore, custom_a: 0.2, custom_b: 0.2, custom_c: 0.2 }, customs);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const total = r.weights.custom_a! + r.weights.custom_b! + r.weights.custom_c!;
    expect(total).toBeLessThanOrEqual(0.3 + 1e-9);
    expect(sum(r.weights)).toBeCloseTo(1, 9);
    for (const id of ["custom_a", "custom_b", "custom_c"]) {
      expect(r.weights[id]).toBeGreaterThanOrEqual(0.05 - 1e-9);
      expect(r.weights[id]).toBeLessThanOrEqual(0.2 + 1e-9);
    }
  });

  it("redistributes ASYMMETRIC weights correctly when the custom-total cap is active (independently computed)", () => {
    // custom total 0.40 > 0.30 so the groups are projected separately:
    //   custom [0.20, 0.15, 0.05] onto sum 0.30 (lo .05, hi .20): lambda = 0.05 -> [0.15, 0.10, 0.05]
    //   core   [0.25, 0.15, 0.10, 0.10] onto sum 0.70 (lo .10, hi .50): lambda = -0.025 -> [0.275, 0.175, 0.125, 0.125]
    const r = normalizeWeights(
      { ai_tool_depth: 0.25, shipped_work: 0.15, ai_judgment: 0.1, recency: 0.1, custom_a: 0.2, custom_b: 0.15, custom_c: 0.05 },
      [c("a"), c("b"), c("c")],
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const want: Record<string, number> = {
      ai_tool_depth: 0.275, shipped_work: 0.175, ai_judgment: 0.125, recency: 0.125,
      custom_a: 0.15, custom_b: 0.1, custom_c: 0.05,
    };
    for (const [id, w] of Object.entries(want)) expect(r.weights[id], id).toBeCloseTo(w, 9);
  });
  it("preserves a valid profile whose custom total is exactly the 30% maximum", () => {
    const w = { ai_tool_depth: 0.175, shipped_work: 0.175, ai_judgment: 0.175, recency: 0.175, custom_a: 0.15, custom_b: 0.15 };
    const r = normalizeWeights(w, [c("a"), c("b")]);
    expect(r.ok && r.adjusted).toBe(false);
    for (const [id, x] of Object.entries(w)) expect(r.ok && r.weights[id], id).toBeCloseTo(x, 9);
    expect(evidenceScore(w, { ai_tool_depth: 4, shipped_work: 4, ai_judgment: 4, recency: 4, custom_a: 4, custom_b: 4 })).toBeCloseTo(1, 9);
  });
  it("rejects an infeasible dimension set instead of adjusting silently", () => {
    const many = Array.from({ length: 7 }, (_, i) => c(`d${i}`));
    expect(normalizeWeights({ ai_tool_depth: 1 }, many)).toEqual({ ok: false, reason: "infeasible_dimension_set" });
  });

  it("rejects no weight at all", () => {
    expect(normalizeWeights({})).toEqual({ ok: false, reason: "no_weight" });
    expect(normalizeWeights({ recency: 0 })).toEqual({ ok: false, reason: "no_weight" });
  });

  it("rejects unknown, negative, non-finite and non-number weights", () => {
    expect(normalizeWeights({ nope: 1 })).toEqual({ ok: false, reason: "unknown_dimension:nope" });
    expect(normalizeWeights({ recency: -1 })).toEqual({ ok: false, reason: "invalid_weight" });
    expect(normalizeWeights({ recency: NaN })).toEqual({ ok: false, reason: "invalid_weight" });
    expect(normalizeWeights({ recency: Infinity })).toEqual({ ok: false, reason: "invalid_weight" });
    expect(normalizeWeights({ recency: "1" as unknown as number })).toEqual({ ok: false, reason: "invalid_weight" });
  });

  it("rejects a __proto__ key in the proposal and as a custom id", () => {
    const evil = JSON.parse('{"__proto__": 1, "recency": 1}') as Record<string, number>;
    expect(normalizeWeights(evil)).toEqual({ ok: false, reason: "unknown_dimension:__proto__" });
    expect(normalizeWeights({}, [{ id: "__proto__" }])).toEqual({ ok: false, reason: "invalid_custom_id:__proto__" });
  });

  it("does not overflow on huge finite weights", () => {
    const r = normalizeWeights({ ai_tool_depth: 1.7e308, shipped_work: 1e308 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.values(r.weights).every(Number.isFinite)).toBe(true);
    expect(sum(r.weights)).toBeCloseTo(1, 9);
    expect(r.weights.ai_tool_depth).toBeGreaterThan(r.weights.shipped_work!);
  });

  it("is deterministic", () => {
    const p = { ai_tool_depth: 0.7, shipped_work: 0.2, ai_judgment: 0.05, recency: 0.05 };
    expect(normalizeWeights(p)).toEqual(normalizeWeights(p));
  });
});

describe("evidenceScore", () => {
  const allFour = { ai_tool_depth: 4, shipped_work: 4, ai_judgment: 4, recency: 4 };
  it("uses a fixed denominator and counts no_evidence as zero", () => {
    expect(evidenceScore(equalCore, allFour)).toBeCloseTo(1, 9);
    expect(evidenceScore(equalCore, { ...allFour, recency: "no_evidence" })).toBeCloseTo(0.75, 9);
  });
  it("applies each weight to its own score, and counts a score of 1 as 1", () => {
    const w = { ai_tool_depth: 0.5, shipped_work: 0.2, ai_judgment: 0.2, recency: 0.1 };
    // (0.5*1 + 0.2*2 + 0.2*3 + 0.1*4) / 4
    expect(evidenceScore(w, { ai_tool_depth: 1, shipped_work: 2, ai_judgment: 3, recency: 4 })).toBeCloseTo(0.475, 9);
    // swapping the scores between dimensions must change the result (weights are per dimension)
    expect(evidenceScore(w, { ai_tool_depth: 4, shipped_work: 3, ai_judgment: 2, recency: 1 })).toBeCloseTo(0.775, 9);
  });
  it("applies unequal weights when a dimension has no evidence", () => {
    const w = { ai_tool_depth: 0.5, shipped_work: 0.2, ai_judgment: 0.2, recency: 0.1 };
    // (0 + 0.2*2 + 0.2*3 + 0.1*4) / 4
    expect(evidenceScore(w, { ai_tool_depth: "no_evidence", shipped_work: 2, ai_judgment: 3, recency: 4 })).toBeCloseTo(0.35, 9);
  });
  it("an all-gap candidate is complete, not an error: every requirement is a gap and the internal aggregate is zero", () => {
    const gaps = Object.fromEntries(CORE_DIMENSION_IDS.map((id) => [id, "no_evidence" as const]));
    expect(evidenceScore(equalCore, gaps)).toBe(0);
  });
  it("accepts namespaced custom dimensions", () => {
    const w = { ai_tool_depth: 0.2, shipped_work: 0.2, ai_judgment: 0.2, recency: 0.2, custom_x: 0.2 };
    expect(evidenceScore(w, { ...allFour, custom_x: 2 })).toBeCloseTo(0.9, 9);
  });
  it("rejects weights missing a core dimension", () => {
    expect(() => evidenceScore({ ai_tool_depth: 0.5, shipped_work: 0.5 }, { ai_tool_depth: 1, shipped_work: 1 })).toThrow(
      /missing core dimension/,
    );
  });
  it("rejects negative, NaN, infinite and unknown-key weights", () => {
    expect(() => evidenceScore({ ...equalCore, recency: -0.5, shipped_work: 1 }, allFour)).toThrow(/invalid weight/);
    expect(() => evidenceScore({ ...equalCore, recency: NaN }, allFour)).toThrow(/invalid weight/);
    expect(() => evidenceScore({ ...equalCore, recency: Infinity }, allFour)).toThrow(/invalid weight/);
    expect(() => evidenceScore({ ...equalCore, bogus: 0 }, allFour)).toThrow(/unknown dimension/);
  });
  describe("enforces the weight policy on stored weights", () => {
    const core = (a: number, b: number, c: number, d: number) => ({ ai_tool_depth: a, shipped_work: b, ai_judgment: c, recency: d });
    it("rejects a core weight above 50% or below 10%, each on its own", () => {
      expect(() => evidenceScore(core(1, 0, 0, 0), allFour)).toThrow(/outside the policy bounds/);
      expect(() => evidenceScore(core(0.55, 0.15, 0.15, 0.15), allFour)).toThrow(/outside the policy bounds/);
      expect(() => evidenceScore(core(0.45, 0.45, 0.1, 0), allFour)).toThrow(/outside the policy bounds/);
      expect(() => evidenceScore(core(0.3, 0.3, 0.3, 0.09999), allFour)).toThrow(/outside the policy bounds/);
    });
    it("accepts the exact core bounds", () => {
      expect(evidenceScore(core(0.5, 0.2, 0.2, 0.1), allFour)).toBeCloseTo(1, 9);
    });
    it("rejects a custom weight above 20% or below 5%, each on its own", () => {
      expect(() => evidenceScore({ ...core(0.2, 0.2, 0.2, 0.19), custom_x: 0.21 }, { ...allFour, custom_x: 1 })).toThrow(/outside the policy bounds/);
      expect(() => evidenceScore({ ...core(0.25, 0.25, 0.25, 0.21), custom_x: 0.04 }, { ...allFour, custom_x: 1 })).toThrow(/outside the policy bounds/);
    });
    it("rejects custom weights that exceed the 30% total even when each is within bounds", () => {
      const w = { ...core(0.15, 0.15, 0.125, 0.125), custom_a: 0.15, custom_b: 0.15, custom_c: 0.15 };
      expect(() => evidenceScore(w, { ...allFour, custom_a: 1, custom_b: 1, custom_c: 1 })).toThrow(/total cap/);
    });
  });
  it("rejects weights that do not sum to 1, missing scores and invalid scores", () => {
    expect(() => evidenceScore({ ...equalCore, recency: 0.2 }, allFour)).toThrow(/sum to 1/);
    expect(() => evidenceScore(equalCore, { ai_tool_depth: 1 })).toThrow(/missing score/);
    for (const bad of [0, 5, 2.5, NaN]) {
      expect(() => evidenceScore(equalCore, { ...allFour, recency: bad })).toThrow(/invalid score/);
    }
  });
});

describe("confidence: each condition on its own", () => {
  const r = (sourceId: string, direct: boolean) => ({ sourceId, direct });
  it("high needs 3+ receipts AND 2+ sources AND 2+ direct", () => {
    expect(confidence([r("s1", true), r("s2", true), r("s2", false)])).toBe("high");
  });
  it("two direct receipts from two sources is only medium (needs 3 receipts)", () => {
    expect(confidence([r("s1", true), r("s2", true)])).toBe("medium");
  });
  it("three receipts from two sources with one direct is only medium (needs 2 direct)", () => {
    expect(confidence([r("s1", true), r("s2", false), r("s2", false)])).toBe("medium");
  });
  it("three direct receipts from one source is only medium (needs 2 sources)", () => {
    expect(confidence([r("s1", true), r("s1", true), r("s1", true)])).toBe("medium");
  });
  it("medium with 2 receipts or 1 direct; low otherwise", () => {
    expect(confidence([r("s1", false), r("s2", false)])).toBe("medium");
    expect(confidence([r("s1", true)])).toBe("medium");
    expect(confidence([r("s1", false)])).toBe("low");
    expect(confidence([])).toBe("low");
  });
});
```

- [ ] **Step 2: Run the test(s) to verify they fail**

Run: `npm test --workspace @truthboard/core -- scoring.test.ts`
Expected: FAIL, the test files cannot resolve their `../src/...` modules.

- [ ] **Step 3: Write the implementation**

Create `packages/core/src/scoring.ts`:

```ts
export type DimensionKind = "core" | "custom";

export interface Dimension {
  id: string;
  kind: DimensionKind;
}

export const CORE_DIMENSION_IDS = [
  "ai_tool_depth",
  "shipped_work",
  "ai_judgment",
  "recency",
] as const;

export const CORE_DIMENSIONS: readonly Dimension[] = Object.freeze(
  CORE_DIMENSION_IDS.map((id) => Object.freeze({ id, kind: "core" as const })),
);

/** Weight bounds from spec 7.2. */
export const BOUNDS = {
  core: { min: 0.1, max: 0.5 },
  custom: { min: 0.05, max: 0.2 },
  customTotalMax: 0.3,
} as const;

/** Company-defined dimension ids are namespaced, so they can never collide with core ids or object internals. */
const CUSTOM_ID = /^custom_[a-z0-9_]{1,32}$/;

export interface CustomDimension {
  id: string;
}

export type NormalizeResult =
  | { ok: true; weights: Record<string, number>; adjusted: boolean }
  | { ok: false; reason: string };

export type DimensionSetResult = { ok: true; dims: Dimension[] } | { ok: false; reason: string };

/**
 * The only way to obtain a dimension set: the four core dimensions are always present and
 * always kind "core"; company-defined dimensions are always kind "custom" (spec 6a, 7.2).
 */
export function buildDimensionSet(custom: CustomDimension[]): DimensionSetResult {
  const seen = new Set<string>(CORE_DIMENSION_IDS);
  for (const c of custom) {
    if (typeof c.id !== "string" || !CUSTOM_ID.test(c.id)) return { ok: false, reason: `invalid_custom_id:${c.id}` };
    if (seen.has(c.id)) return { ok: false, reason: `duplicate_dimension:${c.id}` };
    seen.add(c.id);
  }
  return { ok: true, dims: [...CORE_DIMENSIONS, ...custom.map((c) => ({ id: c.id, kind: "custom" as const }))] };
}

const EPS = 1e-9;
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Euclidean projection of p onto { lo <= w <= hi, sum(w) = total }.
 * Finds the shift lambda with sum(clamp(p - lambda, lo, hi)) = total by bisection.
 */
function projectBox(p: number[], lo: number[], hi: number[], total: number): number[] {
  if (p.length === 0) return [];
  let a = Math.min(...p.map((x, i) => x - hi[i]!));
  let b = Math.max(...p.map((x, i) => x - lo[i]!));
  const clampAt = (lambda: number) =>
    p.map((x, i) => Math.min(hi[i]!, Math.max(lo[i]!, x - lambda)));
  for (let iter = 0; iter < 200; iter++) {
    const mid = (a + b) / 2;
    if (sum(clampAt(mid)) > total) a = mid;
    else b = mid;
  }
  return clampAt((a + b) / 2);
}

/**
 * Normalize proposed weights onto the bounded set of spec 7.2 for the four core dimensions
 * plus any company-defined dimensions. Deterministic. An infeasible set is rejected,
 * never silently adjusted. `adjusted` is true if scaling or clamping changed anything.
 */
export function normalizeWeights(
  proposed: Record<string, number>,
  custom: CustomDimension[] = [],
): NormalizeResult {
  const set = buildDimensionSet(custom);
  if (!set.ok) return set;
  const dims = set.dims;
  const ids = dims.map((d) => d.id);
  const idSet = new Set(ids);
  for (const key of Object.keys(proposed)) {
    if (!idSet.has(key)) return { ok: false, reason: `unknown_dimension:${key}` };
  }
  const raw = ids.map((id) => (has(proposed, id) ? proposed[id] : 0));
  if (raw.some((x) => typeof x !== "number" || !Number.isFinite(x) || x < 0)) {
    return { ok: false, reason: "invalid_weight" };
  }
  const rawNums = raw as number[];
  const max = Math.max(...rawNums);
  if (max === 0) return { ok: false, reason: "no_weight" };

  // Overflow-safe rescale: divide by the max first, so no intermediate sum can overflow.
  const byMax = rawNums.map((x) => x / max);
  const total = sum(byMax);
  const scaled = byMax.map((x) => x / total);
  const rescaled = !(Math.abs(sum(rawNums) - 1) <= 1e-6);

  const lo = dims.map((d) => BOUNDS[d.kind].min);
  const hi = dims.map((d) => BOUNDS[d.kind].max);
  const coreIdx = dims.flatMap((d, i) => (d.kind === "core" ? [i] : []));
  const customIdx = dims.flatMap((d, i) => (d.kind === "custom" ? [i] : []));
  const pick = (arr: number[], idx: number[]) => idx.map((i) => arr[i]!);

  const coreLo = sum(pick(lo, coreIdx));
  const coreHi = sum(pick(hi, coreIdx));
  const customLo = sum(pick(lo, customIdx));
  const customHi = sum(pick(hi, customIdx));
  const cMin = Math.max(customLo, 1 - coreHi);
  const cMax = Math.min(customHi, BOUNDS.customTotalMax, 1 - coreLo);
  if (cMin > cMax + EPS) return { ok: false, reason: "infeasible_dimension_set" };

  let w = projectBox(scaled, lo, hi, 1);
  if (sum(pick(w, customIdx)) > cMax + EPS) {
    const cw = projectBox(pick(scaled, customIdx), pick(lo, customIdx), pick(hi, customIdx), cMax);
    const kw = projectBox(pick(scaled, coreIdx), pick(lo, coreIdx), pick(hi, coreIdx), 1 - cMax);
    w = new Array<number>(dims.length).fill(0);
    customIdx.forEach((i, k) => (w[i] = cw[k]!));
    coreIdx.forEach((i, k) => (w[i] = kw[k]!));
  }

  // Post-conditions: never return weights that break an invariant.
  const okBounds = w.every((x, i) => Number.isFinite(x) && x >= lo[i]! - EPS && x <= hi[i]! + EPS);
  const okSum = Math.abs(sum(w) - 1) <= 1e-9;
  const okCustom = sum(pick(w, customIdx)) <= BOUNDS.customTotalMax + EPS;
  if (!okBounds || !okSum || !okCustom) return { ok: false, reason: "normalization_failed" };

  const weights: Record<string, number> = Object.create(null);
  ids.forEach((id, i) => (weights[id] = w[i]!));
  const clamped = w.some((x, i) => Math.abs(x - scaled[i]!) > 1e-6);
  return { ok: true, weights, adjusted: rescaled || clamped };
}

export type DimensionScore = number | "no_evidence";

/** Throws unless the weights obey the spec 7.2 bounds (individual and custom-total). */
function assertWeightPolicy(weights: Record<string, number>): void {
  let customTotal = 0;
  for (const id of Object.keys(weights)) {
    const kind: DimensionKind = (CORE_DIMENSION_IDS as readonly string[]).includes(id) ? "core" : "custom";
    const w = weights[id]!;
    if (w < BOUNDS[kind].min - EPS || w > BOUNDS[kind].max + EPS) {
      throw new Error(`weight for ${id} is outside the policy bounds`);
    }
    if (kind === "custom") customTotal += w;
  }
  if (customTotal > BOUNDS.customTotalMax + EPS) throw new Error("custom weights exceed the total cap");
}

/**
 * Evidence score in [0, 1]: sum(weight_i * score_i) / 4 over ALL dimensions in the set.
 * It rates the strength of a candidate's approved evidence against a job's requirements. It is never
 * a rating of the person and must not be used to hide, reject or screen out anyone (spec 7.2).
 * Weights must include every core dimension, be finite, obey the policy bounds, and sum to 1.
 * `no_evidence` contributes 0 but is a gap, not a low score (spec 7.2).
 */
export function evidenceScore(
  weights: Record<string, number>,
  scores: Record<string, DimensionScore>,
): number {
  const ids = Object.keys(weights);
  for (const core of CORE_DIMENSION_IDS) {
    if (!ids.includes(core)) throw new Error(`missing core dimension ${core}`);
  }
  for (const id of ids) {
    if (!(CORE_DIMENSION_IDS as readonly string[]).includes(id) && !CUSTOM_ID.test(id)) {
      throw new Error(`unknown dimension ${id}`);
    }
    const w = weights[id]!;
    if (typeof w !== "number" || !Number.isFinite(w) || w < 0) throw new Error(`invalid weight for ${id}`);
  }
  assertWeightPolicy(weights);
  if (Math.abs(sum(ids.map((id) => weights[id]!)) - 1) > 1e-6) throw new Error("weights must sum to 1");
  let acc = 0;
  for (const id of ids) {
    if (!has(scores, id)) throw new Error(`missing score for ${id}`);
    const s = scores[id]!;
    if (s === "no_evidence") continue;
    if (!Number.isInteger(s) || s < 1 || s > 4) throw new Error(`invalid score for ${id}: ${s}`);
    acc += weights[id]! * s;
  }
  return acc / 4;
}

export interface SupportingReceipt {
  sourceId: string;
  /** Direct evidence (e.g. a shipped repo), as opposed to self-described. */
  direct: boolean;
}

export type Confidence = "low" | "medium" | "high";

/** Spec 7.2 confidence rule. */
export function confidence(receipts: SupportingReceipt[]): Confidence {
  const n = receipts.length;
  const sources = new Set(receipts.map((r) => r.sourceId)).size;
  const direct = receipts.filter((r) => r.direct).length;
  if (n >= 3 && sources >= 2 && direct >= 2) return "high";
  if (n >= 2 || direct >= 1) return "medium";
  return "low";
}
```

- [ ] **Step 4: Run the test(s) and the typecheck to verify they pass**

Run: `npm test --workspace @truthboard/core -- scoring.test.ts && npm run typecheck --workspace @truthboard/core`
Expected: every test PASSES; typecheck prints nothing and exits 0.

- [ ] **Step 5: Quick mutation check**

Copy the file (`cp packages/core/src/scoring.ts /tmp/scoring.ts.bak`), delete ONE guard clause the tests are meant to protect, run the test file(s), confirm at least one test FAILS, then copy the backup back and rerun to confirm green. (Task 10 runs the full systematic sweep; this catches an obviously toothless test early.)

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/scoring.ts packages/core/test/scoring.test.ts
git commit -m "feat(core): bounded weight normalization, evidence score and confidence"
```

- [ ] **Step: Codex review (loop until clean)**

Run: `scripts/codex-review.sh "dimension-set integrity (core always present, custom namespaced, no __proto__), overflow-safe normalization, bounds and feasibility, policy enforcement on stored weights (each bound separately), fixed-denominator evidence score, no_evidence handling, confidence rule with each condition independent" "$(cat .git/task-base-t2)"`
Expected: exit code 0 and first line `CLEAN`. Exit 1 means findings: fix every one (or write down in the commit message why a finding is wrong), commit, and rerun the SAME command. It reviews the cumulative diff since the task began, so each rerun covers the original work plus all fixes. Exit 2 means the review itself failed (read the diagnostics path it prints); fix the cause and rerun. A task is not done until this exits 0.

### Task 3: Evidence dates, recency bands and valid_until

**Spec:** 4 (evidence date contract, receipt dating by support mode), 7.2 (recency, valid_until)

**Files:**
- Create: `packages/core/src/evidence-date.ts`
- Create: `packages/core/test/evidence-date.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `resolveWorkDate`, `addMonthsUTC`, `recencyBand`, `nextBoundary`, `receiptDate(mode, excerptDates, now)`, `validUntil`, types `DateCandidate`, `RecencyBand`, `SupportMode`. `validUntil` is stored on `EvaluationRecord.validUntil` (Task 4).

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t3`

- [ ] **Step 1: Write the failing test(s)**

Create `packages/core/test/evidence-date.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  addMonthsUTC,
  nextBoundary,
  receiptDate as receiptDateAt,
  recencyBand,
  resolveWorkDate,
  validUntil,
} from "../src/evidence-date";

const d = (s: string) => new Date(s);
const now = d("2026-11-05T00:00:00Z");
const receiptDate = (mode: Parameters<typeof receiptDateAt>[0], dates: Parameters<typeof receiptDateAt>[1]) => receiptDateAt(mode, dates, now);

describe("resolveWorkDate", () => {
  it("takes the earliest non-rejected date", () => {
    const r = resolveWorkDate(
      [
        { kind: "publication", date: d("2026-09-01T00:00:00Z") },
        { kind: "source_work", date: d("2026-03-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("2026-03-01T00:00:00Z"));
  });

  it("lets an earlier self-reported work date beat a recent publication date", () => {
    const r = resolveWorkDate(
      [
        { kind: "publication", date: d("2026-10-01T00:00:00Z") },
        { kind: "self_reported", date: d("2023-05-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("2023-05-01T00:00:00Z"));
  });

  it("rejects a work date later than the publication upper bound", () => {
    const r = resolveWorkDate(
      [
        { kind: "publication", date: d("2025-01-01T00:00:00Z") },
        { kind: "self_reported", date: d("2026-06-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("2025-01-01T00:00:00Z"));
    expect(r.rejected.map((x) => x.reason)).toEqual(["after_publication"]);
  });

  it("uses the earliest publication as the bound, so re-publication never resets age", () => {
    const r = resolveWorkDate(
      [
        { kind: "publication", date: d("2024-01-01T00:00:00Z") },
        { kind: "publication", date: d("2026-10-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("2024-01-01T00:00:00Z"));
  });

  describe("a work date later than the EARLIEST publication is rejected, whatever the publication order", () => {
    const early = d("2024-01-01T00:00:00Z");
    const late = d("2026-01-01T00:00:00Z");
    const between = d("2025-01-01T00:00:00Z");
    for (const kind of ["self_reported", "source_work"] as const) {
      for (const [name, pubs] of [["early first", [early, late]], ["late first", [late, early]]] as const) {
        it(`${kind}, publications ${name}`, () => {
          const work = { kind, date: between };
          const r = resolveWorkDate([...pubs.map((date) => ({ kind: "publication" as const, date })), work], now);
          expect(r.rejected).toEqual([{ candidate: work, reason: "after_publication" }]);
          expect(r.date).toEqual(early);
          expect(r.missing).toBe(false);
        });
      }
    }
    it("a work date on or before the earliest publication is kept (and the earlier one wins)", () => {
      const r = resolveWorkDate(
        [
          { kind: "publication", date: late },
          { kind: "source_work", date: early },
          { kind: "self_reported", date: d("2023-06-01T00:00:00Z") },
        ],
        now,
      );
      expect(r.rejected).toEqual([]);
      expect(r.date).toEqual(d("2023-06-01T00:00:00Z"));
    });
  });

  it("keeps very old dates as the earliest evidence; they never make old work look fresh", () => {
    const r = resolveWorkDate(
      [
        { kind: "self_reported", date: d("1969-06-01T00:00:00Z") },
        { kind: "publication", date: d("2026-11-01T00:00:00Z") },
      ],
      now,
    );
    expect(r.date).toEqual(d("1969-06-01T00:00:00Z"));
    expect(recencyBand(r.date, now)).toBe("24+");
  });

  it("throws on an invalid now instead of accepting future dates", () => {
    expect(() => resolveWorkDate([{ kind: "self_reported", date: d("2027-01-01T00:00:00Z") }], new Date("nope"))).toThrow(
      /invalid now/,
    );
    expect(() => recencyBand(d("2026-01-01T00:00:00Z"), new Date("nope"))).toThrow(/invalid now/);
    expect(() => nextBoundary(d("2026-01-01T00:00:00Z"), new Date("nope"))).toThrow(/invalid now/);
  });

  it("rejects future and invalid dates", () => {
    const r = resolveWorkDate(
      [
        { kind: "self_reported", date: d("2027-01-01T00:00:00Z") },
        { kind: "self_reported", date: new Date("nope") },
      ],
      now,
    );
    expect(r.date).toBeNull();
    expect(r.missing).toBe(true);
    expect(r.rejected.map((x) => x.reason).sort()).toEqual(["future", "invalid"]);
  });

  it("reports a missing date when there are no candidates", () => {
    expect(resolveWorkDate([], now)).toEqual({ date: null, rejected: [], missing: true });
  });
});

describe("addMonthsUTC", () => {
  it("clamps to the end of a shorter month", () => {
    expect(addMonthsUTC(d("2026-08-31T00:00:00Z"), 6)).toEqual(d("2027-02-28T00:00:00Z"));
    expect(addMonthsUTC(d("2023-08-31T00:00:00Z"), 6)).toEqual(d("2024-02-29T00:00:00Z"));
  });
  it("does not remap years 0-99 to 1900-1999", () => {
    expect(addMonthsUTC(d("0099-01-01T00:00:00Z"), 6)).toEqual(d("0099-07-01T00:00:00Z"));
  });
  it("rolls the year over", () => {
    expect(addMonthsUTC(d("2026-11-15T00:00:00Z"), 6)).toEqual(d("2027-05-15T00:00:00Z"));
    expect(addMonthsUTC(d("2026-11-15T00:00:00Z"), 24)).toEqual(d("2028-11-15T00:00:00Z"));
  });
});

describe("recencyBand and nextBoundary", () => {
  it("assigns bands by months since the date", () => {
    expect(recencyBand(d("2026-08-01T00:00:00Z"), now)).toBe("0-6");
    expect(recencyBand(d("2026-02-01T00:00:00Z"), now)).toBe("6-12");
    expect(recencyBand(d("2025-03-01T00:00:00Z"), now)).toBe("12-24");
    expect(recencyBand(d("2023-01-01T00:00:00Z"), now)).toBe("24+");
  });
  it("changes band exactly at +6, +12 and +24 months: just before, exactly at, just after", () => {
    const date = d("2026-05-05T00:00:00Z");
    const band = (iso: string) => recencyBand(date, d(iso));
    expect(band("2026-11-04T23:59:59Z")).toBe("0-6");
    expect(band("2026-11-05T00:00:00Z")).toBe("6-12");
    expect(band("2026-11-05T00:00:01Z")).toBe("6-12");
    expect(band("2027-05-04T23:59:59Z")).toBe("6-12");
    expect(band("2027-05-05T00:00:00Z")).toBe("12-24");
    expect(band("2027-05-05T00:00:01Z")).toBe("12-24");
    expect(band("2028-05-04T23:59:59Z")).toBe("12-24");
    expect(band("2028-05-05T00:00:00Z")).toBe("24+");
    expect(band("2028-05-05T00:00:01Z")).toBe("24+");
  });
  it("treats a missing date as the oldest band", () => {
    expect(recencyBand(null, now)).toBe("24+");
  });
  it("changes band exactly at the boundary", () => {
    const date = d("2026-05-05T00:00:00Z");
    expect(recencyBand(date, d("2026-11-04T23:59:59Z"))).toBe("0-6");
    expect(recencyBand(date, d("2026-11-05T00:00:00Z"))).toBe("6-12");
  });
  it("returns the next boundary, or null in the oldest band or with no date", () => {
    expect(nextBoundary(d("2026-08-01T00:00:00Z"), now)).toEqual(d("2027-02-01T00:00:00Z"));
    expect(nextBoundary(d("2023-01-01T00:00:00Z"), now)).toBeNull();
    expect(nextBoundary(null, now)).toBeNull();
  });
});

describe("nextBoundary and validUntil find each band boundary in turn", () => {
  const date = d("2026-05-05T00:00:00Z");
  it("0-6 months old: the next boundary is +6 months", () => {
    expect(nextBoundary(date, d("2026-06-01T00:00:00Z"))).toEqual(d("2026-11-05T00:00:00Z"));
    expect(validUntil([date], d("2026-06-01T00:00:00Z"))).toEqual(d("2026-11-05T00:00:00Z"));
  });
  it("6-12 months old (including exactly at +6): the next boundary is +12 months", () => {
    expect(nextBoundary(date, d("2026-11-05T00:00:00Z"))).toEqual(d("2027-05-05T00:00:00Z"));
    expect(nextBoundary(date, d("2027-05-04T23:59:59Z"))).toEqual(d("2027-05-05T00:00:00Z"));
    expect(validUntil([date], d("2027-01-01T00:00:00Z"))).toEqual(d("2027-05-05T00:00:00Z"));
  });
  it("12-24 months old (including exactly at +12): the next boundary is +24 months", () => {
    expect(nextBoundary(date, d("2027-05-05T00:00:00Z"))).toEqual(d("2028-05-05T00:00:00Z"));
    expect(nextBoundary(date, d("2028-05-04T23:59:59Z"))).toEqual(d("2028-05-05T00:00:00Z"));
    expect(validUntil([date], d("2027-09-01T00:00:00Z"))).toEqual(d("2028-05-05T00:00:00Z"));
  });
  it("24+ months old (including exactly at +24): there is no further boundary", () => {
    expect(nextBoundary(date, d("2028-05-05T00:00:00Z"))).toBeNull();
    expect(validUntil([date], d("2029-01-01T00:00:00Z"))).toBeNull();
  });
});

describe("receiptDate", () => {
  it("independent: latest dated excerpt, ignoring undated ones", () => {
    expect(receiptDate("independent", [d("2024-01-01T00:00:00Z"), d("2026-01-01T00:00:00Z"), null])).toEqual(
      d("2026-01-01T00:00:00Z"),
    );
    expect(receiptDate("independent", [null, null])).toBeNull();
  });
  it("joint: oldest necessary excerpt; any missing date makes it missing", () => {
    expect(receiptDate("joint", [d("2024-01-01T00:00:00Z"), d("2026-01-01T00:00:00Z")])).toEqual(
      d("2024-01-01T00:00:00Z"),
    );
    expect(receiptDate("joint", [d("2024-01-01T00:00:00Z"), null])).toBeNull();
  });
  it("is missing with no excerpts", () => {
    expect(receiptDate("independent", [])).toBeNull();
    expect(receiptDate("joint", [])).toBeNull();
  });
});

describe("time of day is preserved (anniversaries are exact to the millisecond)", () => {
  const date = d("2026-05-05T13:47:21.123Z");
  it("addMonthsUTC keeps hours, minutes, seconds and milliseconds", () => {
    expect(addMonthsUTC(date, 6)).toEqual(d("2026-11-05T13:47:21.123Z"));
    expect(addMonthsUTC(date, 12)).toEqual(d("2027-05-05T13:47:21.123Z"));
    expect(addMonthsUTC(d("2026-08-31T23:59:59.999Z"), 6)).toEqual(d("2027-02-28T23:59:59.999Z"));
  });
  it("nextBoundary, validUntil and recencyBand use the exact timestamp", () => {
    expect(nextBoundary(date, d("2026-06-01T00:00:00Z"))).toEqual(d("2026-11-05T13:47:21.123Z"));
    expect(validUntil([date], d("2026-06-01T00:00:00Z"))).toEqual(d("2026-11-05T13:47:21.123Z"));
    expect(recencyBand(date, d("2026-11-05T13:47:21.122Z"))).toBe("0-6");
    expect(recencyBand(date, d("2026-11-05T13:47:21.123Z"))).toBe("6-12");
  });
});

describe("a date exactly equal to now is not in the future", () => {
  it("is accepted", () => {
    const r = resolveWorkDate([{ kind: "self_reported", date: now }], now);
    expect(r.rejected).toEqual([]);
    expect(r.date).toEqual(now);
    expect(resolveWorkDate([{ kind: "self_reported", date: new Date(now.getTime() + 1) }], now).rejected.map((x) => x.reason)).toEqual(["future"]);
  });
});

describe("a work date exactly equal to the earliest publication is kept", () => {
  for (const kind of ["self_reported", "source_work"] as const) {
    it(kind, () => {
      const at = d("2025-01-01T00:00:00Z");
      const r = resolveWorkDate([{ kind: "publication", date: at }, { kind, date: at }], now);
      expect(r.rejected).toEqual([]);
      expect(r.date).toEqual(at);
    });
  }
});

describe("input validation at public entry points", () => {
  it("validUntil and receiptDate reject invalid dates instead of returning null", () => {
    expect(() => validUntil([], new Date("nope"))).toThrow(/invalid now/);
    expect(() => validUntil([d("2026-01-01T00:00:00Z")], new Date("nope"))).toThrow(/invalid now/);
    expect(() => receiptDate("independent", [new Date("nope")])).toThrow(/invalid evidence date/);
    expect(() => receiptDate("joint", [d("2026-01-01T00:00:00Z"), new Date("nope")])).toThrow(/invalid evidence date/);
  });
});

describe("validUntil", () => {
  it("is the earliest upcoming boundary across the whole input set", () => {
    expect(validUntil([d("2026-08-01T00:00:00Z"), d("2026-06-01T00:00:00Z")], now)).toEqual(
      d("2026-12-01T00:00:00Z"),
    );
  });
  it("is null when no boundary lies ahead (all oldest, undated, or empty)", () => {
    expect(validUntil([d("2023-01-01T00:00:00Z"), null], now)).toBeNull();
    expect(validUntil([], now)).toBeNull();
  });
});

describe("direct entry points reject what the contract rejects", () => {
  const future = d("2026-11-05T00:00:00.001Z"); // now + 1ms
  it("recencyBand, nextBoundary and validUntil reject an evidence date later than now", () => {
    for (const later of [future, d("2027-01-01T00:00:00Z"), d("9999-01-01T00:00:00Z")]) {
      expect(() => recencyBand(later, now), later.toISOString()).toThrow(/in the future/);
      expect(() => nextBoundary(later, now), later.toISOString()).toThrow(/in the future/);
      expect(() => validUntil([d("2026-01-01T00:00:00Z"), later], now), later.toISOString()).toThrow(/in the future/);
    }
  });
  it("still accepts an evidence date exactly equal to now", () => {
    expect(recencyBand(now, now)).toBe("0-6");
    expect(nextBoundary(now, now)).toEqual(d("2027-05-05T00:00:00Z"));
  });
  it("rejects an invalid evidence date passed directly", () => {
    expect(() => recencyBand(new Date("nope"), now)).toThrow(/invalid evidence date/);
    expect(() => nextBoundary(new Date("nope"), now)).toThrow(/invalid evidence date/);
  });
});

describe("malformed candidates and modes throw; unparseable dates are recorded, never used", () => {
  const ok = { kind: "publication" as const, date: d("2026-09-01T00:00:00Z") };
  it("throws on an unknown kind, a non-Date date, or a non-object candidate", () => {
    expect(() => resolveWorkDate([{ kind: "guess" as never, date: d("2026-01-01T00:00:00Z") }], now)).toThrow(/invalid date candidate/);
    expect(() => resolveWorkDate([ok, { kind: "source_work", date: "2026-01-01" as never }], now)).toThrow(/invalid date candidate/);
    expect(() => resolveWorkDate([ok, { kind: "source_work", date: 1767225600000 as never }], now)).toThrow(/invalid date candidate/);
    expect(() => resolveWorkDate([ok, null as never], now)).toThrow(/invalid date candidate/);
    expect(() => resolveWorkDate([ok, undefined as never], now)).toThrow(/invalid date candidate/);
  });
  it("throws before returning anything, even when other candidates are fine", () => {
    expect(() => resolveWorkDate([{ kind: "nope" as never, date: d("2026-01-01T00:00:00Z") }, ok], now)).toThrow(/invalid date candidate/);
  });
  it("a Date that does not parse is recorded as rejected and the publication bound still applies", () => {
    const r = resolveWorkDate([ok, { kind: "self_reported", date: new Date("nope") }], now);
    expect(r.date).toEqual(d("2026-09-01T00:00:00Z"));
    expect(r.rejected.map((x) => x.reason)).toEqual(["invalid"]);
  });
  it("receiptDate rejects an unknown support mode, even with no excerpt dates", () => {
    expect(() => receiptDate("both" as never, [d("2026-01-01T00:00:00Z")])).toThrow(/invalid support mode/);
    expect(() => receiptDate("both" as never, [])).toThrow(/invalid support mode/);
    expect(() => receiptDate(undefined as never, [])).toThrow(/invalid support mode/);
  });
});

describe("addMonthsUTC offsets", () => {
  const base = d("2026-01-31T12:00:00Z");
  it("rejects anything that is not a safe integer", () => {
    for (const bad of [NaN, Infinity, -Infinity, 1.5, -0.5, 2 ** 53, -(2 ** 53), "6" as never, null as never, undefined as never]) {
      expect(() => addMonthsUTC(base, bad), String(bad)).toThrow(/months must be a safe integer/);
    }
  });
  it("rejects an offset that leaves the representable date range", () => {
    expect(() => addMonthsUTC(d("2026-01-01T00:00:00Z"), 1e12)).toThrow(/out of range/);
    expect(() => addMonthsUTC(new Date(8.64e15), 1)).toThrow(/out of range|invalid/);
    expect(() => addMonthsUTC(new Date(-8.64e15), -1)).toThrow(/out of range|invalid/);
    // The offset itself stays in range but the end of the month does not: the result must still be rejected, never an Invalid Date.
    expect(() => addMonthsUTC(new Date(8.64e15), 0)).toThrow(/invalid result/);
  });
  it("accepts zero and negative whole offsets", () => {
    expect(addMonthsUTC(base, 0)).toEqual(base);
    expect(addMonthsUTC(d("2026-03-31T00:00:00Z"), -1)).toEqual(d("2026-02-28T00:00:00Z"));
  });
});

describe("collection arguments must be real arrays with no holes", () => {
  const good = d("2026-01-01T00:00:00Z");
  const notArrays = ["", "abc", {}, { length: 1, 0: good }, null, undefined, 5, new Set([good])];
  it("resolveWorkDate, receiptDate and validUntil throw for a non-array", () => {
    for (const bad of notArrays) {
      expect(() => resolveWorkDate(bad as never, now), String(bad)).toThrow(/candidates must be an array/);
      expect(() => receiptDate("joint", bad as never), String(bad)).toThrow(/excerpt dates must be an array/);
      expect(() => receiptDate("independent", bad as never), String(bad)).toThrow(/excerpt dates must be an array/);
      expect(() => validUntil(bad as never, now), String(bad)).toThrow(/receipt dates must be an array/);
    }
  });
  it("a hole in a sparse array is rejected like an explicit undefined", () => {
    const sparse = new Array(1) as never[];
    expect(() => resolveWorkDate(sparse as never, now)).toThrow(/invalid date candidate/);
    expect(() => receiptDate("joint", sparse as never)).toThrow(/invalid evidence date/);
    expect(() => receiptDate("independent", sparse as never)).toThrow(/invalid evidence date/);
    expect(() => validUntil(sparse as never, now)).toThrow(/invalid evidence date/);
    const holey = [good, , good] as never[]; // eslint-disable-line no-sparse-arrays
    expect(() => validUntil(holey as never, now)).toThrow(/invalid evidence date/);
  });
  it("still accepts empty arrays", () => {
    expect(resolveWorkDate([], now)).toEqual({ date: null, rejected: [], missing: true });
    expect(receiptDate("joint", [])).toBeNull();
    expect(validUntil([], now)).toBeNull();
  });
});

describe("receiptDate applies the same date contract as the rest of the module", () => {
  const past = d("2026-01-01T00:00:00Z");
  const oneMsAhead = d("2026-11-05T00:00:00.001Z");
  const farFuture = d("2027-01-01T00:00:00Z");
  for (const mode of ["independent", "joint"] as const) {
    it(`${mode}: rejects a future excerpt date alone, with a past one, and with a missing one`, () => {
      expect(() => receiptDateAt(mode, [farFuture], now)).toThrow(/in the future/);
      expect(() => receiptDateAt(mode, [past, farFuture], now)).toThrow(/in the future/);
      expect(() => receiptDateAt(mode, [farFuture, past], now)).toThrow(/in the future/);
      expect(() => receiptDateAt(mode, [null, farFuture], now)).toThrow(/in the future/);
      expect(() => receiptDateAt(mode, [oneMsAhead], now)).toThrow(/in the future/);
    });
    it(`${mode}: accepts an excerpt date exactly equal to now`, () => {
      expect(receiptDateAt(mode, [now], now)).toEqual(now);
    });
    it(`${mode}: requires a valid now`, () => {
      expect(() => receiptDateAt(mode, [past], new Date("nope"))).toThrow(/invalid now/);
      expect(() => receiptDateAt(mode, [], new Date("nope"))).toThrow(/invalid now/);
      expect(() => receiptDateAt(mode, [past], undefined as never)).toThrow(/invalid now/);
    });
  }
});
```

- [ ] **Step 2: Run the test(s) to verify they fail**

Run: `npm test --workspace @truthboard/core -- evidence-date.test.ts`
Expected: FAIL, the test files cannot resolve their `../src/...` modules.

- [ ] **Step 3: Write the implementation**

Create `packages/core/src/evidence-date.ts`:

```ts
export type DateKind = "source_work" | "publication" | "self_reported";

export interface DateCandidate {
  kind: DateKind;
  date: Date;
}

export type RejectionReason = "invalid" | "future" | "after_publication";

function assertValidDate(d: Date, label: string): void {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) throw new Error(`invalid ${label}`);
}

function assertArray(value: unknown, label: string): void {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
}

const DATE_KINDS: readonly DateKind[] = ["source_work", "publication", "self_reported"];
const SUPPORT_MODES: readonly string[] = ["independent", "joint"];

/** A non-null evidence date must be valid and not later than now (spec 4: future dates are rejected). */
function assertUsableEvidenceDate(date: Date, now: Date): void {
  assertValidDate(date, "evidence date");
  if (date.getTime() > now.getTime()) throw new Error("evidence date is in the future");
}

export interface ResolvedDate {
  /** Effective work date, or null when missing (treated as the oldest band). */
  date: Date | null;
  rejected: { candidate: DateCandidate; reason: RejectionReason }[];
  missing: boolean;
}

/**
 * Spec 4 evidence date contract. The effective date is the EARLIEST non-rejected
 * candidate. Publication dates are an upper bound for work dates: a work date
 * later than the earliest publication is rejected. Future dates are rejected.
 */
export function resolveWorkDate(candidates: DateCandidate[], now: Date): ResolvedDate {
  assertValidDate(now, "now");
  assertArray(candidates, "candidates");
  const rejected: ResolvedDate["rejected"] = [];
  const valid: DateCandidate[] = [];
  for (const c of candidates) {
    // Structurally malformed input is a caller bug and throws. A real Date that does not parse is recorded as rejected.
    if (c === null || typeof c !== "object" || !(c.date instanceof Date) || !DATE_KINDS.includes(c.kind)) {
      throw new Error("invalid date candidate");
    }
    if (Number.isNaN(c.date.getTime())) rejected.push({ candidate: c, reason: "invalid" });
    else if (c.date.getTime() > now.getTime()) rejected.push({ candidate: c, reason: "future" });
    else valid.push(c);
  }
  const pubTimes = valid.filter((c) => c.kind === "publication").map((c) => c.date.getTime());
  const upper = pubTimes.length ? Math.min(...pubTimes) : undefined;
  const remaining: DateCandidate[] = [];
  for (const c of valid) {
    if (c.kind !== "publication" && upper !== undefined && c.date.getTime() > upper) {
      rejected.push({ candidate: c, reason: "after_publication" });
    } else {
      remaining.push(c);
    }
  }
  if (remaining.length === 0) return { date: null, rejected, missing: true };
  const earliest = Math.min(...remaining.map((c) => c.date.getTime()));
  return { date: new Date(earliest), rejected, missing: false };
}

/**
 * Add calendar months in UTC, clamping the day (Jan 31 + 1 month = Feb 28/29).
 * Uses setUTC* only: Date.UTC remaps years 0-99 to 1900-1999.
 */
export function addMonthsUTC(date: Date, months: number): Date {
  assertValidDate(date, "date");
  if (!Number.isSafeInteger(months)) throw new Error("months must be a safe integer");
  const day = date.getUTCDate();
  const r = new Date(date.getTime());
  r.setUTCDate(1);
  r.setUTCMonth(date.getUTCMonth() + months);
  if (Number.isNaN(r.getTime())) throw new Error("date out of range");
  const lastDay = new Date(r.getTime());
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  r.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  assertValidDate(r, "result");
  return r;
}

export type RecencyBand = "0-6" | "6-12" | "12-24" | "24+";

/** Missing date counts as the oldest band (spec 4). */
export function recencyBand(date: Date | null, now: Date): RecencyBand {
  assertValidDate(now, "now");
  if (date === null) return "24+";
  assertUsableEvidenceDate(date, now);
  if (now < addMonthsUTC(date, 6)) return "0-6";
  if (now < addMonthsUTC(date, 12)) return "6-12";
  if (now < addMonthsUTC(date, 24)) return "12-24";
  return "24+";
}

/** The next moment this date changes band, or null if already in the oldest band. */
export function nextBoundary(date: Date | null, now: Date): Date | null {
  assertValidDate(now, "now");
  if (date === null) return null;
  assertUsableEvidenceDate(date, now);
  for (const months of [6, 12, 24]) {
    const boundary = addMonthsUTC(date, months);
    if (boundary > now) return boundary;
  }
  return null;
}

export type SupportMode = "independent" | "joint";

/**
 * Receipt dating by support mode (spec 4).
 * independent: latest date among independently sufficient excerpts (null if none dated).
 * joint: oldest date among the necessary excerpts; any missing date makes it missing.
 */
export function receiptDate(mode: SupportMode, excerptDates: (Date | null)[], now: Date): Date | null {
  assertValidDate(now, "now");
  if (!SUPPORT_MODES.includes(mode)) throw new Error("invalid support mode");
  assertArray(excerptDates, "excerpt dates");
  // Every non-null excerpt date must be valid and not in the future, before any aggregation or early return.
  for (const d of excerptDates) if (d !== null) assertUsableEvidenceDate(d, now);
  if (excerptDates.length === 0) return null;
  if (mode === "independent") {
    const dated = excerptDates.filter((d): d is Date => d !== null);
    if (dated.length === 0) return null;
    return new Date(Math.max(...dated.map((d) => d.getTime())));
  }
  if (excerptDates.some((d) => d === null)) return null;
  return new Date(Math.min(...(excerptDates as Date[]).map((d) => d.getTime())));
}

/**
 * valid_until across the whole approved input set: the earliest upcoming band
 * boundary, or null when no boundary lies ahead (time alone never invalidates).
 */
export function validUntil(receiptDates: (Date | null)[], now: Date): Date | null {
  assertValidDate(now, "now");
  assertArray(receiptDates, "receipt dates");
  // A for-of loop visits holes in a sparse array (as undefined, which nextBoundary rejects); map would skip them.
  const boundaries: Date[] = [];
  for (const d of receiptDates) {
    const b = nextBoundary(d, now);
    if (b !== null) boundaries.push(b);
  }
  if (boundaries.length === 0) return null;
  return new Date(Math.min(...boundaries.map((b) => b.getTime())));
}
```

- [ ] **Step 4: Run the test(s) and the typecheck to verify they pass**

Run: `npm test --workspace @truthboard/core -- evidence-date.test.ts && npm run typecheck --workspace @truthboard/core`
Expected: every test PASSES; typecheck prints nothing and exits 0.

- [ ] **Step 5: Quick mutation check**

Copy the file (`cp packages/core/src/evidence-date.ts /tmp/evidence-date.ts.bak`), delete ONE guard clause the tests are meant to protect, run the test file(s), confirm at least one test FAILS, then copy the backup back and rerun to confirm green. (Task 10 runs the full systematic sweep; this catches an obviously toothless test early.)

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/evidence-date.ts packages/core/test/evidence-date.test.ts
git commit -m "feat(core): evidence date resolution, recency bands and valid_until"
```

- [ ] **Step: Codex review (loop until clean)**

Run: `scripts/codex-review.sh "earliest-date-wins with publication upper bound (very old dates never make work look fresh), invalid inputs throw at every entry point, year 0-99 handling, month-end clamping, band boundaries to the second, null valid_until, joint versus independent receipt dating" "$(cat .git/task-base-t3)"`
Expected: exit code 0 and first line `CLEAN`. Exit 1 means findings: fix every one (or write down in the commit message why a finding is wrong), commit, and rerun the SAME command. It reviews the cumulative diff since the task began, so each rerun covers the original work plus all fixes. Exit 2 means the review itself failed (read the diagnostics path it prints); fix the cause and rerun. A task is not done until this exits 0.

### Task 4: Versions, evaluation validity and publish decision

**Spec:** 4 (validity predicate, request generation, superseded versus discarded), 8.3 (deletion generations); every versioned binding in the spec (receipt, job and artifact versions, generations)

**Files:**
- Create: `packages/core/src/versions.ts`
- Create: `packages/core/src/evaluation.ts`
- Create: `packages/core/test/versions.test.ts`
- Create: `packages/core/test/evaluation.test.ts`

**Interfaces:**
- Consumes: nothing at runtime (Task 3's `validUntil` output is stored on `EvaluationRecord.validUntil` by later plans).
- Produces: `isVersion`, `isGeneration`, `assertVersion(n, label)`, `nextVersion(n, label)` (safe-integer only; Tasks 5 and 7 consume them), `approvedInputSetHash(refs)`, `selectValid(evaluations, effective, now)`, `publishDecision(started, current, resultValidUntil, now)` (decisions: `publish`, `discard_deleted`, `ineligible`, `superseded`, `already_published`, `expired`; `CurrentState.completeGenerations` lists the generations that already have a complete result, read in the commit transaction), types `EvaluationContext`, `EvaluationRecord`, `EffectiveContext`, `WorkerContext`, `CurrentState`, `PublishDecision`. Every record and context carries the candidate id, job id and job version.

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t4`

- [ ] **Step 1: Write the failing test(s)**

Create `packages/core/test/versions.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { assertVersion, isGeneration, isVersion, nextVersion } from "../src/versions";

const BAD = [0, -1, 1.5, NaN, Infinity, -Infinity, 2 ** 53, 2 ** 53 + 1, "1", null, undefined, {}];

describe("isVersion / isGeneration", () => {
  it("accepts only positive safe integers as versions", () => {
    for (const ok of [1, 2, 41, Number.MAX_SAFE_INTEGER]) expect(isVersion(ok), String(ok)).toBe(true);
    for (const bad of BAD) expect(isVersion(bad), String(bad)).toBe(false);
  });
  it("accepts non-negative safe integers as generations", () => {
    for (const ok of [0, 1, Number.MAX_SAFE_INTEGER]) expect(isGeneration(ok), String(ok)).toBe(true);
    for (const bad of [-1, 1.5, NaN, Infinity, 2 ** 53, "0", null]) expect(isGeneration(bad), String(bad)).toBe(false);
  });
});

describe("assertVersion", () => {
  it("throws a labelled error for every invalid value", () => {
    for (const bad of BAD) expect(() => assertVersion(bad, "job version"), String(bad)).toThrow(/invalid job version/);
    expect(() => assertVersion(7, "job version")).not.toThrow();
  });
});

describe("nextVersion", () => {
  it("increments", () => {
    expect(nextVersion(1, "x")).toBe(2);
    expect(nextVersion(Number.MAX_SAFE_INTEGER - 1, "x")).toBe(Number.MAX_SAFE_INTEGER);
  });
  it("refuses to increment past the safe-integer range instead of reusing a version", () => {
    expect(() => nextVersion(Number.MAX_SAFE_INTEGER, "job version")).toThrow(/job version exhausted/);
  });
  it("refuses to increment an invalid version", () => {
    for (const bad of [0, -1, 1.5, NaN, 2 ** 53]) expect(() => nextVersion(bad, "x"), String(bad)).toThrow(/invalid x/);
  });
});
```

Create `packages/core/test/evaluation.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  approvedInputSetHash,
  publishDecision,
  selectValid,
  type CurrentState,
  type EffectiveContext,
  type EvaluationRecord,
  type WorkerContext,
} from "../src/evaluation";

const now = new Date("2026-11-05T00:00:00Z");
const eff: EffectiveContext = {
  candidateId: "k1",
  jobId: "j1",
  jobVersion: 2,
  rubricVersion: "r1",
  promptVersion: "p1",
  modelConfig: "m1",
  inputSetHash: "h1",
};
const ev = (over: Partial<EvaluationRecord> = {}): EvaluationRecord => ({
  ...eff,
  id: "e1",
  status: "complete",
  requestGeneration: 1,
  validUntil: null,
  ...over,
});

describe("approvedInputSetHash", () => {
  it("is order-independent and changes when any version changes", () => {
    const a = approvedInputSetHash([{ id: "a", version: 1 }, { id: "b", version: 1 }]);
    expect(approvedInputSetHash([{ id: "b", version: 1 }, { id: "a", version: 1 }])).toBe(a);
    expect(approvedInputSetHash([{ id: "a", version: 2 }, { id: "b", version: 1 }])).not.toBe(a);
  });
  it("changes when one receipt is replaced by another at the same version", () => {
    expect(approvedInputSetHash([{ id: "a", version: 1 }])).not.toBe(approvedInputSetHash([{ id: "b", version: 1 }]));
    const set = (x: string) => approvedInputSetHash([{ id: "a", version: 1 }, { id: x, version: 2 }, { id: "c", version: 3 }]);
    expect(set("b")).not.toBe(set("z"));
  });
  it("changes when a receipt is added, even one that would not be cited", () => {
    const a = approvedInputSetHash([{ id: "a", version: 1 }]);
    expect(approvedInputSetHash([{ id: "a", version: 1 }, { id: "z", version: 1 }])).not.toBe(a);
  });
  it("rejects unsafe integer versions", () => {
    expect(() => approvedInputSetHash([{ id: "a", version: 2 ** 53 }])).toThrow(/invalid receipt version/);
  });
  it("rejects ambiguous ids, bad versions and duplicates", () => {
    expect(() => approvedInputSetHash([{ id: "a@1", version: 1 }])).toThrow(/invalid receipt id/);
    expect(() => approvedInputSetHash([{ id: "a", version: 0 }])).toThrow(/invalid receipt version/);
    expect(() => approvedInputSetHash([{ id: "a", version: 1 }, { id: "a", version: 2 }])).toThrow(/duplicate/);
  });
});

describe("selectValid", () => {
  it("returns a current complete evaluation", () => {
    expect(selectValid([ev()], eff, now)?.id).toBe("e1");
  });
  it("is scoped to the candidate and job: another candidate's or job's evaluation never matches", () => {
    expect(selectValid([ev({ candidateId: "k2" })], eff, now)).toBeNull();
    expect(selectValid([ev({ jobId: "j2" })], eff, now)).toBeNull();
    // identical empty-input hashes and job-version numbers across candidates must not collide
    const same = [ev({ id: "other", candidateId: "k2", requestGeneration: 9 }), ev({ id: "mine" })];
    expect(selectValid(same, eff, now)?.id).toBe("mine");
  });
  it("does not fall back to an older generation when the newest is invalid", () => {
    const old = ev({ id: "old", requestGeneration: 1 });
    const newer = ev({ id: "new", requestGeneration: 2, inputSetHash: "other" });
    expect(selectValid([old, newer], eff, now)).toBeNull();
  });
  it("ignores pending, error, stale and superseded results", () => {
    for (const status of ["pending", "error", "stale", "superseded"] as const) {
      expect(selectValid([ev({ status })], eff, now)).toBeNull();
    }
  });
  it("is invalid when the input set, rubric, prompt, model or job version differs", () => {
    expect(selectValid([ev({ inputSetHash: "x" })], eff, now)).toBeNull();
    expect(selectValid([ev({ rubricVersion: "r0" })], eff, now)).toBeNull();
    expect(selectValid([ev({ promptVersion: "p0" })], eff, now)).toBeNull();
    expect(selectValid([ev({ modelConfig: "m0" })], eff, now)).toBeNull();
    expect(selectValid([ev({ jobVersion: 1 })], eff, now)).toBeNull();
  });
  it("expires at valid_until independent of any scheduler, and null never expires", () => {
    const soon = ev({ validUntil: new Date("2026-11-05T00:00:00Z") });
    expect(selectValid([soon], eff, new Date("2026-11-04T23:59:59Z"))?.id).toBe("e1");
    expect(selectValid([soon], eff, now)).toBeNull();
    expect(selectValid([ev({ validUntil: null })], eff, new Date("2040-01-01T00:00:00Z"))?.id).toBe("e1");
  });
  it("throws on an invalid now", () => {
    expect(() => selectValid([ev()], eff, new Date("nope"))).toThrow(/invalid now/);
  });
  it("rejects unsafe, fractional, zero, negative and infinite job versions", () => {
    for (const bad of [0, -1, 1.5, Infinity, NaN, 2 ** 53]) {
      expect(() => selectValid([ev()], { ...eff, jobVersion: bad }, now), String(bad)).toThrow(/invalid job version/);
      expect(selectValid([ev({ jobVersion: bad })], eff, now), String(bad)).toBeNull();
    }
  });
  it("picks the highest generation regardless of the order of the records", () => {
    const g1 = ev({ id: "g1", requestGeneration: 1 });
    const g2 = ev({ id: "g2", requestGeneration: 2 });
    const g3 = ev({ id: "g3", requestGeneration: 3, inputSetHash: "changed" });
    expect(selectValid([g1, g2], eff, now)?.id).toBe("g2");
    expect(selectValid([g2, g1], eff, now)?.id).toBe("g2");
    expect(selectValid([g1, g3, g2], eff, now)).toBeNull();
    expect(selectValid([g3, g2, g1], eff, now)).toBeNull();
  });
  it("another job's or another job version's higher-generation record never suppresses the valid one", () => {
    const mine = ev({ id: "mine", requestGeneration: 1 });
    expect(selectValid([mine, ev({ id: "otherJob", jobId: "j2", requestGeneration: 9 })], eff, now)?.id).toBe("mine");
    expect(selectValid([mine, ev({ id: "otherVersion", jobVersion: 1, requestGeneration: 9 })], eff, now)?.id).toBe("mine");
    expect(selectValid([ev({ id: "otherJob", jobId: "j2", requestGeneration: 9 }), mine], eff, now)?.id).toBe("mine");
  });
  it("fails closed on an ambiguous top generation", () => {
    expect(selectValid([ev({ id: "a" }), ev({ id: "b" })], eff, now)).toBeNull();
  });
  it("fails closed on a malformed validUntil or an unsafe generation", () => {
    expect(selectValid([ev({ validUntil: new Date("nope") })], eff, now)).toBeNull();
    expect(selectValid([ev({ requestGeneration: 2 ** 53 })], eff, now)).toBeNull();
    expect(selectValid([ev({ requestGeneration: -1 })], eff, now)).toBeNull();
  });
});

describe("publishDecision", () => {
  const started: WorkerContext = {
    ...eff,
    requestGeneration: 3,
    deletionGeneration: 0,
    eligibilityRulesVersion: "rv1",
  };
  const current: CurrentState = { ...started, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] };
  const decide = (over: Partial<CurrentState> = {}, validUntil: Date | null = null, at = now) =>
    publishDecision(started, { ...current, ...over }, validUntil, at);

  it("publishes when nothing changed", () => {
    expect(decide()).toBe("publish");
  });
  it("discards all content on a deletion generation mismatch or tombstone", () => {
    expect(decide({ deletionGeneration: 1 })).toBe("discard_deleted");
    expect(decide({ tombstoned: true })).toBe("discard_deleted");
  });
  it("is ineligible when eligibility is no longer allowed or its rules version changed", () => {
    expect(decide({ eligibilityAllowed: false })).toBe("ineligible");
    expect(decide({ eligibilityRulesVersion: "rv2" })).toBe("ineligible");
    expect(decide({ eligibilityRulesVersion: null })).toBe("ineligible");
  });
  it("never treats a missing or empty compliance fingerprint as an allowed decision, even when both sides match", () => {
    for (const missing of [null, ""]) {
      const noRules: WorkerContext = { ...started, eligibilityRulesVersion: missing };
      expect(publishDecision(noRules, { ...noRules, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] }, null, now), String(missing)).toBe("ineligible");
    }
    const undef = { ...started, eligibilityRulesVersion: undefined as unknown as string };
    expect(publishDecision(undef, { ...undef, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] }, null, now)).toBe("ineligible");
  });
  it("supersedes on EACH changed input: generation, receipts, job version, rubric, prompt, model", () => {
    expect(decide({ requestGeneration: 4 })).toBe("superseded");
    expect(decide({ inputSetHash: "h2" })).toBe("superseded");
    expect(decide({ jobVersion: 3 })).toBe("superseded");
    expect(decide({ rubricVersion: "r2" })).toBe("superseded");
    expect(decide({ promptVersion: "p2" })).toBe("superseded");
    expect(decide({ modelConfig: "m2" })).toBe("superseded");
  });
  it("is expired if a recency boundary passed during the run", () => {
    expect(decide({}, new Date("2026-11-04T00:00:00Z"))).toBe("expired");
    expect(decide({}, now)).toBe("expired");
    expect(decide({}, new Date("2026-11-06T00:00:00Z"))).toBe("publish");
  });
  it("an invalid clock does not stop deletion from discarding content, but throws otherwise", () => {
    const bad = new Date("nope");
    expect(decide({ tombstoned: true }, null, bad)).toBe("discard_deleted");
    expect(decide({ deletionGeneration: 1 }, null, bad)).toBe("discard_deleted");
    expect(() => decide({}, null, bad)).toThrow(/invalid now/);
    expect(() => decide({ eligibilityAllowed: false }, null, bad)).toThrow(/invalid now/);
    // the candidate/job scope check still comes first
    expect(() => publishDecision(started, { ...current, tombstoned: true, candidateId: "other" }, null, bad)).toThrow(/different candidate or job/);
  });
  it("a retry for a generation that already has a complete result must not publish a second one", () => {
    expect(decide({ completeGenerations: [3] })).toBe("already_published");
    expect(decide({ completeGenerations: [1, 2, 3] })).toBe("already_published");
    expect(decide({ completeGenerations: [1, 2] })).toBe("publish");
    expect(decide({ completeGenerations: [] })).toBe("publish");
    expect(() => decide({ completeGenerations: [1.5] })).toThrow(/invalid generation/);
    expect(() => decide({ completeGenerations: [0, -1] })).toThrow(/invalid generation/);
    expect(() => decide({ completeGenerations: ["3" as never] })).toThrow(/invalid generation/);
    expect(() => decide({ completeGenerations: undefined as never })).toThrow(/must be an array/);
    expect(() => decide({ completeGenerations: "3" as never })).toThrow(/must be an array/);
  });
  it("a result below an existing complete generation is superseded, because reads would never select it", () => {
    expect(decide({ completeGenerations: [4] })).toBe("superseded");
    expect(decide({ completeGenerations: [1, 2, 4] })).toBe("superseded");
    expect(decide({ completeGenerations: [1, 2, 3, 4] })).toBe("superseded");
    expect(decide({ completeGenerations: [3, 2, 1] })).toBe("already_published");
  });
  it("publication/read parity: publishing below a stale higher generation is refused, so reads never go null because of it", () => {
    const stale = ev({ id: "g4", requestGeneration: 4, inputSetHash: "old", status: "complete" });
    const records = [stale];
    const verdict = decide({ completeGenerations: records.map((r) => r.requestGeneration) });
    expect(verdict).toBe("superseded");
    // the read side agrees that generation 4 (stale) is the only candidate and is not valid for the effective context
    expect(selectValid(records, eff, now)).toBeNull();
  });
  it("already_published ranks below deletion, eligibility and supersession, and above expiry", () => {
    const past = new Date("2026-11-04T00:00:00Z");
    expect(decide({ completeGenerations: [3], tombstoned: true })).toBe("discard_deleted");
    expect(decide({ completeGenerations: [3], eligibilityAllowed: false })).toBe("ineligible");
    expect(decide({ completeGenerations: [9], requestGeneration: 9, inputSetHash: "h2" })).toBe("superseded");
    expect(decide({ completeGenerations: [3] }, past)).toBe("already_published");
  });
  it("publication cannot create an ambiguous top generation: a retry after a successful publish is refused and reads still work", () => {
    const records: EvaluationRecord[] = [];
    const commit = () => {
      const verdict = decide({ completeGenerations: records.filter((r) => r.status === "complete").map((r) => r.requestGeneration) });
      if (verdict === "publish") records.push({ ...eff, id: `e${records.length + 1}`, status: "complete", requestGeneration: started.requestGeneration, validUntil: null });
      return verdict;
    };
    expect(commit()).toBe("publish");
    expect(commit()).toBe("already_published");
    expect(commit()).toBe("already_published");
    expect(records).toHaveLength(1);
    expect(selectValid(records, eff, now)?.id).toBe("e1");
  });
  it("has the precedence deletion > ineligible > superseded > expired", () => {
    const past = new Date("2026-11-04T00:00:00Z");
    expect(decide({ tombstoned: true, eligibilityAllowed: false, requestGeneration: 9 }, past)).toBe("discard_deleted");
    expect(decide({ eligibilityAllowed: false, requestGeneration: 9 }, past)).toBe("ineligible");
    expect(decide({ requestGeneration: 9 }, past)).toBe("superseded");
  });
  it("deletion discards content even when the rest of the result metadata is malformed", () => {
    expect(decide({ tombstoned: true }, new Date("nope"))).toBe("discard_deleted");
    expect(decide({ deletionGeneration: 1 }, new Date("nope"))).toBe("discard_deleted");
    expect(decide({ tombstoned: true, requestGeneration: 2 ** 53 })).toBe("discard_deleted");
    expect(decide({ tombstoned: true, jobVersion: 2 ** 53 })).toBe("discard_deleted");
    // ...but without a deletion, malformed metadata still throws
    expect(() => decide({}, new Date("nope"))).toThrow(/invalid validUntil/);
  });
  it("rejects unsafe job versions so a changed job version cannot look unchanged", () => {
    const big = { ...started, jobVersion: 2 ** 53 };
    expect(() => publishDecision(big, { ...big, jobVersion: 2 ** 53 + 1, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] }, null, now)).toThrow(
      /invalid job version/,
    );
    for (const bad of [0, -1, 1.5, Infinity, NaN]) {
      expect(() => decide({ jobVersion: bad }), String(bad)).toThrow(/invalid job version/);
    }
  });
  it("rejects a malformed validUntil and unsafe generations", () => {
    expect(() => decide({}, new Date("nope"))).toThrow(/invalid validUntil/);
    expect(() => decide({ requestGeneration: 2 ** 53 })).toThrow(/invalid generation/);
    const unsafeBoth = { ...started, deletionGeneration: 2 ** 53 };
    expect(() => publishDecision(unsafeBoth, { ...unsafeBoth, tombstoned: false, eligibilityAllowed: true, completeGenerations: [] }, null, now)).toThrow(/invalid generation/);
    expect(() => publishDecision({ ...started, requestGeneration: -1 }, current, null, now)).toThrow(/invalid generation/);
  });
  describe("parity with selectValid: publication refuses exactly what reads refuse", () => {
    const mismatches: [string, Partial<EffectiveContext>][] = [
      ["input set", { inputSetHash: "h2" }],
      ["job version", { jobVersion: 3 }],
      ["rubric", { rubricVersion: "r2" }],
      ["prompt", { promptVersion: "p2" }],
      ["model", { modelConfig: "m2" }],
    ];
    for (const [name, change] of mismatches) {
      it(`${name} mismatch: not published and not selectable`, () => {
        expect(decide(change as Partial<CurrentState>)).not.toBe("publish");
        // the record was computed under `started`; reads use the (changed) effective context
        const record = ev({ requestGeneration: 3 });
        expect(selectValid([record], { ...eff, ...change }, now)).toBeNull();
      });
    }
    it("expiry: both refuse an expired result, both accept an unexpired one", () => {
      const past = new Date("2026-11-04T00:00:00Z");
      expect(decide({}, past)).toBe("expired");
      expect(selectValid([ev({ requestGeneration: 3, validUntil: past })], eff, now)).toBeNull();
      const future = new Date("2026-11-06T00:00:00Z");
      expect(decide({}, future)).toBe("publish");
      expect(selectValid([ev({ requestGeneration: 3, validUntil: future })], eff, now)?.id).toBe("e1");
    });
    it("invalid expiry: both refuse", () => {
      expect(() => decide({}, new Date("nope"))).toThrow();
      expect(selectValid([ev({ validUntil: new Date("nope") })], eff, now)).toBeNull();
    });
  });
  it("throws if the commit state belongs to a different candidate or job, or now is invalid", () => {
    expect(() => decide({ candidateId: "k2" })).toThrow(/different candidate or job/);
    expect(() => decide({ jobId: "j2" })).toThrow(/different candidate or job/);
    expect(() => decide({}, null, new Date("nope"))).toThrow(/invalid now/);
  });
});
```

- [ ] **Step 2: Run the test(s) to verify they fail**

Run: `npm test --workspace @truthboard/core -- versions.test.ts evaluation.test.ts`
Expected: FAIL, the test files cannot resolve their `../src/...` modules.

- [ ] **Step 3: Write the implementation**

Create `packages/core/src/versions.ts`:

```ts
/**
 * Versions and generations are compared by equality all over the system (receipt versions,
 * job versions, artifact versions, request and deletion generations). Above 2**53 distinct
 * integers collapse to the same number, so every one of them must be a safe integer.
 */
export function isVersion(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 1;
}

export function isGeneration(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}

export function assertVersion(n: unknown, label: string): asserts n is number {
  if (!isVersion(n)) throw new Error(`invalid ${label}`);
}

/** Checked increment: refuses to reuse a version when the safe-integer range is exhausted. */
export function nextVersion(n: number, label: string): number {
  assertVersion(n, label);
  const next = n + 1;
  if (!Number.isSafeInteger(next)) throw new Error(`${label} exhausted`);
  return next;
}
```

Create `packages/core/src/evaluation.ts`:

```ts
import { createHash } from "node:crypto";
import { assertVersion, isGeneration, isVersion } from "./versions";

export interface ReceiptVersionRef {
  id: string;
  version: number;
}

/** Hash of the FULL approved Receipt set (not only cited ones). Order-independent. */
export function approvedInputSetHash(refs: ReceiptVersionRef[]): string {
  const seen = new Set<string>();
  const lines = refs.map((r) => {
    if (!/^[A-Za-z0-9_-]+$/.test(r.id)) throw new Error(`invalid receipt id: ${r.id}`);
    if (!isVersion(r.version)) {
      throw new Error(`invalid receipt version for ${r.id}`);
    }
    if (seen.has(r.id)) throw new Error(`duplicate receipt id: ${r.id}`);
    seen.add(r.id);
    return `${r.id}@${r.version}`;
  });
  lines.sort();
  return createHash("sha256").update(lines.join("\n")).digest("hex");
}

export type EvaluationStatus = "pending" | "complete" | "error" | "stale" | "superseded";

/** Everything that defines which Evaluation is "the current one" for a candidate and job. */
export interface EvaluationContext {
  candidateId: string;
  jobId: string;
  jobVersion: number;
  rubricVersion: string;
  promptVersion: string;
  modelConfig: string;
  inputSetHash: string;
}

export interface EvaluationRecord extends EvaluationContext {
  id: string;
  status: EvaluationStatus;
  requestGeneration: number;
  validUntil: Date | null;
}

export type EffectiveContext = EvaluationContext;

function assertValidNow(now: Date): void {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new Error("invalid now");
}

/** Shared by reads and publication so the two can never disagree (spec 4, single predicate). */
function sameContext(a: EvaluationContext, b: EvaluationContext): boolean {
  return (
    a.candidateId === b.candidateId &&
    a.jobId === b.jobId &&
    a.jobVersion === b.jobVersion &&
    a.rubricVersion === b.rubricVersion &&
    a.promptVersion === b.promptVersion &&
    a.modelConfig === b.modelConfig &&
    a.inputSetHash === b.inputSetHash
  );
}

function expiryState(validUntil: Date | null, now: Date): "valid" | "expired" | "invalid" {
  if (validUntil === null) return "valid";
  if (!(validUntil instanceof Date) || Number.isNaN(validUntil.getTime())) return "invalid";
  return now < validUntil ? "valid" : "expired";
}

/**
 * The single validity predicate (spec 4), shared by publication and reads of scores. It never affects list order.
 * Scoped to one candidate, job and job version. Takes the highest-generation `complete`
 * result and returns it only if it is still valid. It never falls back to an older generation,
 * and an ambiguous top generation (two complete results) or a malformed expiry fails closed.
 */
export function selectValid(
  evaluations: EvaluationRecord[],
  effective: EffectiveContext,
  now: Date,
): EvaluationRecord | null {
  assertValidNow(now);
  assertVersion(effective.jobVersion, "job version");
  const complete = evaluations.filter(
    (e) =>
      e.status === "complete" &&
      e.candidateId === effective.candidateId &&
      e.jobId === effective.jobId &&
      e.jobVersion === effective.jobVersion,
  );
  if (complete.length === 0) return null;
  if (complete.some((e) => !isGeneration(e.requestGeneration) || !isVersion(e.jobVersion))) return null;
  const topGeneration = Math.max(...complete.map((e) => e.requestGeneration));
  const tops = complete.filter((e) => e.requestGeneration === topGeneration);
  if (tops.length !== 1) return null;
  const top = tops[0]!;
  if (!sameContext(top, effective)) return null;
  return expiryState(top.validUntil, now) === "valid" ? top : null;
}

export interface WorkerContext extends EvaluationContext {
  requestGeneration: number;
  deletionGeneration: number;
  /** Version fingerprint of the compliance eligibility decision the worker started under. */
  eligibilityRulesVersion: string | null;
}

export interface CurrentState extends WorkerContext {
  tombstoned: boolean;
  /** Eligibility re-evaluated NOW, inside the commit transaction. */
  eligibilityAllowed: boolean;
  /**
   * Request generations that already have a `complete` Evaluation for this candidate, job and job version,
   * read inside the commit transaction. A retry for one of them must not create a second result, because two
   * complete results at the top generation make reads fail closed (selectValid returns null).
   */
  completeGenerations: readonly number[];
}

export type PublishDecision =
  | "publish"
  | "discard_deleted"
  | "ineligible"
  | "superseded"
  | "already_published"
  | "expired";

/**
 * Compare-and-set decision at worker commit (spec 4, 8.3). Applies the same conditions as
 * `selectValid` plus deletion and eligibility, so a stale result is never published.
 * Precedence: deletion (discard ALL content) > ineligible > superseded (including a higher complete generation that
 * reads would select instead) > already published > expired > publish.
 * A worker retry whose generation already has a complete result gets `already_published` and must not write.
 * Eligibility counts as allowed only with a non-empty compliance rules fingerprint that did not change.
 */
export function publishDecision(
  started: WorkerContext,
  current: CurrentState,
  resultValidUntil: Date | null,
  now: Date,
): PublishDecision {
  if (started.candidateId !== current.candidateId || started.jobId !== current.jobId) {
    throw new Error("worker context belongs to a different candidate or job");
  }
  // Deletion wins over everything, including malformed result metadata and an invalid clock: the content must be
  // discarded even if the rest of the worker's output is broken.
  if (current.tombstoned || started.deletionGeneration !== current.deletionGeneration) {
    return "discard_deleted";
  }
  assertValidNow(now);
  for (const g of [started.requestGeneration, started.deletionGeneration, current.requestGeneration, current.deletionGeneration]) {
    if (!isGeneration(g)) throw new Error("invalid generation");
  }
  assertVersion(started.jobVersion, "job version");
  assertVersion(current.jobVersion, "job version");
  const expiry = expiryState(resultValidUntil, now);
  if (expiry === "invalid") throw new Error("invalid validUntil");
  if (!Array.isArray(current.completeGenerations)) throw new Error("completeGenerations must be an array");
  for (const g of current.completeGenerations) if (!isGeneration(g)) throw new Error("invalid generation");
  const rules = started.eligibilityRulesVersion;
  if (
    !current.eligibilityAllowed ||
    typeof rules !== "string" ||
    rules === "" ||
    rules !== current.eligibilityRulesVersion
  ) {
    return "ineligible";
  }
  if (started.requestGeneration !== current.requestGeneration || !sameContext(started, current)) {
    return "superseded";
  }
  // Reads take the highest complete generation and never fall back, so a result below an existing complete one could
  // never be selected: refuse it here with the same rule.
  if (current.completeGenerations.some((g) => g > started.requestGeneration)) return "superseded";
  if (current.completeGenerations.includes(started.requestGeneration)) return "already_published";
  return expiry === "expired" ? "expired" : "publish";
}
```

- [ ] **Step 4: Run the test(s) and the typecheck to verify they pass**

Run: `npm test --workspace @truthboard/core -- versions.test.ts evaluation.test.ts && npm run typecheck --workspace @truthboard/core`
Expected: every test PASSES; typecheck prints nothing and exits 0.

- [ ] **Step 5: Quick mutation check**

Copy the file (`cp packages/core/src/evaluation.ts /tmp/evaluation.ts.bak`), delete ONE guard clause the tests are meant to protect, run the test file(s), confirm at least one test FAILS, then copy the backup back and rerun to confirm green. (Task 10 runs the full systematic sweep; this catches an obviously toothless test early.)

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/versions.ts packages/core/src/evaluation.ts packages/core/test/versions.test.ts packages/core/test/evaluation.test.ts
git commit -m "feat(core): single evaluation validity predicate and publish decision"
```

- [ ] **Step: Codex review (loop until clean)**

Run: `scripts/codex-review.sh "unsafe, fractional, zero, negative and infinite versions everywhere, checked increments, candidate/job scoping so identical hashes cannot collide, no fallback to older generations or ambiguous top generations, publication and reads share one predicate (parity tests), deletion discards content even when other result metadata is malformed, malformed expiry fails closed" "$(cat .git/task-base-t4)"`
Expected: exit code 0 and first line `CLEAN`. Exit 1 means findings: fix every one (or write down in the commit message why a finding is wrong), commit, and rerun the SAME command. It reviews the cumulative diff since the task began, so each rerun covers the original work plus all fixes. Exit 2 means the review itself failed (read the diagnostics path it prints); fix the cause and rerun. A task is not done until this exits 0.

### Task 5: Receipt state machine, citation validation and first-party approval

**Spec:** 4 (Receipt states, versions, validation), 10 (approval is first-party UI only, bound to the receipt version and redacted view hash)

**Files:**
- Create: `packages/core/src/receipt-state.ts`
- Create: `packages/core/test/receipt-state.test.ts`

**Interfaces:**
- Consumes: `assertVersion`, `nextVersion` from Task 4.
- Produces: `claimHash(claim)`, `recordValidation(receipt, validation)`, `approve(receipt, confirmation)`, `reject`, `withdraw`, `invalidate`, `reviseReceipt(receipt, change)`, `isScorable`, types `ReceiptRecord`, `ReceiptValidation` (bound to receipt id, version, claim hash and inputs hash), `ApprovalConfirmation`. The server computes `inputsHash` and `viewHash`; the real citation validator (Plan 5) calls `recordValidation`.

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t5`

- [ ] **Step 1: Write the failing test(s)**

Create `packages/core/test/receipt-state.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  approve,
  claimHash,
  invalidate,
  isScorable,
  recordValidation,
  reject,
  reviseReceipt,
  withdraw,
  type ApprovalConfirmation,
  type ReceiptRecord,
} from "../src/receipt-state";

const base: ReceiptRecord = {
  id: "r1",
  version: 1,
  state: "suggested",
  claim: "Built X",
  viewHash: "v1",
  inputsHash: "i1",
  validation: null,
};
const validationFor = (r: ReceiptRecord) => ({
  receiptId: r.id,
  receiptVersion: r.version,
  claimHash: claimHash(r.claim),
  inputsHash: r.inputsHash,
});
const validated = (r: ReceiptRecord) => recordValidation(r, validationFor(r));
const confirm = (r: ReceiptRecord, over: Partial<ApprovalConfirmation> = {}): ApprovalConfirmation => ({
  channel: "ui",
  receiptId: r.id,
  receiptVersion: r.version,
  viewHash: r.viewHash,
  ...over,
});

describe("approve", () => {
  it("approves a validated receipt from the first-party UI with a matching confirmation", () => {
    const r = validated(base);
    expect(approve(r, confirm(r)).state).toBe("approved");
  });
  it("refuses a receipt that has not passed citation validation", () => {
    expect(() => approve(base, confirm(base))).toThrow(/citation validation/);
  });
  it("refuses a validation recorded for different inputs, an older version, another claim or another receipt", () => {
    const v = validationFor(base);
    for (const bad of [{ inputsHash: "other" }, { receiptVersion: 0 }, { claimHash: claimHash("Built Y") }, { receiptId: "r2" }]) {
      const tampered = { ...base, validation: { ...v, ...bad } };
      expect(() => approve(tampered, confirm(tampered)), JSON.stringify(bad)).toThrow(/citation validation/);
    }
  });
  it("a validation for receipt A cannot approve receipt B, even with identical inputs and version", () => {
    const a = validated(base);
    const b: ReceiptRecord = { ...base, id: "r2", claim: "Built Y", validation: a.validation };
    expect(() => approve(b, confirm(b))).toThrow(/citation validation/);
    expect(() => recordValidation(b, validationFor(a))).toThrow(/does not match/);
  });
  it("a validation for one claim cannot approve a different claim on the same receipt id and inputs", () => {
    const a = validated(base);
    const changed: ReceiptRecord = { ...a, claim: "Built Y" };
    expect(() => approve(changed, confirm(changed))).toThrow(/citation validation/);
  });
  it("refuses an unsafe, zero, negative or fractional version, even with a hand-built matching validation", () => {
    for (const version of [2 ** 53, 0, -1, 1.5, NaN]) {
      const r = { ...base, version };
      expect(() => recordValidation(r, validationFor(r)), String(version)).toThrow(/invalid receipt version/);
      const forged = { ...r, validation: validationFor(r) };
      expect(() => approve(forged, confirm(forged)), String(version)).toThrow(/invalid receipt version/);
    }
  });
  it("refuses MCP and system channels", () => {
    const r = validated(base);
    expect(() => approve(r, confirm(r, { channel: "mcp" }))).toThrow(/first-party UI/);
    expect(() => approve(r, confirm(r, { channel: "system" }))).toThrow(/first-party UI/);
  });
  it("refuses a confirmation bound to a different receipt id or version", () => {
    const r = validated(base);
    expect(() => approve(r, confirm(r, { receiptId: "r2" }))).toThrow(/different receipt version/);
    expect(() => approve(r, confirm(r, { receiptVersion: 0 }))).toThrow(/different receipt version/);
  });
  it("refuses a confirmation bound to a different redacted view", () => {
    const r = validated(base);
    expect(() => approve(r, confirm(r, { viewHash: "stale" }))).toThrow(/does not match/);
  });
  it("only approves suggested receipts", () => {
    const r = validated(base);
    const approved = approve(r, confirm(r));
    expect(() => approve(approved, confirm(approved))).toThrow(/cannot approve/);
  });
});

describe("recordValidation", () => {
  it("must match the receipt's exact id, version, claim and inputs, and only applies to suggested receipts", () => {
    const v = validationFor(base);
    for (const bad of [{ receiptVersion: 2 }, { inputsHash: "zzz" }, { claimHash: "zzz" }, { receiptId: "r9" }]) {
      expect(() => recordValidation(base, { ...v, ...bad }), JSON.stringify(bad)).toThrow(/does not match/);
    }
    const r = validated(base);
    expect(() => recordValidation(approve(r, confirm(r)), v)).toThrow(/cannot validate/);
  });
});

describe("transitions", () => {
  const r = validated(base);
  const approved = approve(r, confirm(r));
  it("rejects only suggested, withdraws only approved", () => {
    expect(reject(base).state).toBe("rejected");
    expect(() => reject(approved)).toThrow();
    expect(withdraw(approved).state).toBe("withdrawn");
    expect(() => withdraw(base)).toThrow();
  });
  it("invalidates suggested or approved, never a terminal state", () => {
    expect(invalidate(approved).state).toBe("invalidated");
    expect(invalidate(base).state).toBe("invalidated");
    expect(() => invalidate(reject(base))).toThrow();
  });
});

describe("reviseReceipt", () => {
  const r = validated(base);
  const approved = approve(r, confirm(r));
  it("a claim change creates a new suggested version with validation cleared and the edit stored", () => {
    const edited = reviseReceipt(approved, { claim: "Built Y", viewHash: "v2", inputsHash: "i3" });
    expect(edited).toMatchObject({ version: 2, state: "suggested", validation: null, claim: "Built Y", viewHash: "v2", inputsHash: "i3" });
    expect(isScorable(edited)).toBe(false);
  });
  it("refuses to revise past the safe-integer version limit instead of reusing a version", () => {
    const top = { ...base, version: Number.MAX_SAFE_INTEGER };
    expect(() => reviseReceipt(top, { claim: "Built Y", viewHash: "v2", inputsHash: "i1" })).toThrow(/version exhausted/);
  });
  it("an inputs-only change (dates or support mode) also creates a new version needing re-validation", () => {
    const edited = reviseReceipt(approved, { claim: "Built X", viewHash: "v1", inputsHash: "i2" });
    expect(edited).toMatchObject({ version: 2, state: "suggested", validation: null });
    expect(() => approve(edited, confirm(edited))).toThrow(/citation validation/);
  });
  it("a view-only change also creates a new version", () => {
    const edited = reviseReceipt(approved, { claim: "Built X", viewHash: "v2", inputsHash: "i1" });
    expect(edited.version).toBe(2);
  });
  it("the old confirmation cannot approve the revised version", () => {
    const old = confirm(r);
    const edited = validated(reviseReceipt(approved, { claim: "Built Y", viewHash: "v1", inputsHash: "i1" }));
    expect(() => approve(edited, old)).toThrow(/different receipt version/);
  });
  it("rejects a no-op edit", () => {
    expect(() => reviseReceipt(base, { claim: "Built X", viewHash: "v1", inputsHash: "i1" })).toThrow(/no change/);
  });
});

describe("isScorable", () => {
  it("is true only for approved", () => {
    const r = validated(base);
    const approved = approve(r, confirm(r));
    expect(isScorable(approved)).toBe(true);
    for (const x of [base, r, reject(base), withdraw(approved), invalidate(approved)]) {
      expect(isScorable(x)).toBe(false);
    }
  });
});

describe("transition matrix: every guard against every state", () => {
  const sug = validated(base);
  const apr = approve(sug, confirm(sug));
  const states = {
    suggested: sug,
    approved: apr,
    rejected: reject(base),
    withdrawn: withdraw(apr),
    invalidated: invalidate(apr),
  } as const;
  const allowed: Record<string, string[]> = {
    approve: ["suggested"],
    reject: ["suggested"],
    withdraw: ["approved"],
    invalidate: ["suggested", "approved"],
    validate: ["suggested"],
  };
  const ops: Record<string, (r: ReceiptRecord) => unknown> = {
    // validation and confirmation are otherwise valid, so only the STATE can cause a refusal
    approve: (r) => approve({ ...r, validation: validationFor(r) }, confirm(r)),
    reject: (r) => reject(r),
    withdraw: (r) => withdraw(r),
    invalidate: (r) => invalidate(r),
    validate: (r) => recordValidation(r, validationFor(r)),
  };
  for (const [op, run] of Object.entries(ops)) {
    for (const [state, receipt] of Object.entries(states)) {
      const ok = allowed[op]!.includes(state);
      it(`${op} from ${state}: ${ok ? "allowed" : "refused"}`, () => {
        if (ok) expect(() => run(receipt)).not.toThrow();
        else expect(() => run(receipt)).toThrow(new RegExp(`cannot ${op}`));
      });
    }
  }
  it("a withdrawn or invalidated receipt cannot be resurrected with its old confirmation", () => {
    for (const r of [states.withdrawn, states.invalidated, states.rejected]) {
      expect(() => approve(r, confirm(sug))).toThrow(/cannot approve/);
    }
  });
});

describe("claim hashing is exact", () => {
  const lone = (code: number) => String.fromCharCode(code); // an unpaired UTF-16 surrogate
  it("distinguishes claims that differ only in an unpaired surrogate, and from the replacement character", () => {
    const hashes = [`Built X${lone(0xd800)}`, `Built X${lone(0xd801)}`, `Built X${lone(0xdc00)}`, "Built X\ufffd", "Built X"].map(claimHash);
    expect(new Set(hashes).size).toBe(5);
  });
  it("one claim's validation cannot approve a claim that differs only in a surrogate", () => {
    const first = validated({ ...base, claim: `Built X${lone(0xd800)}` });
    const swapped: ReceiptRecord = { ...first, claim: `Built X${lone(0xd801)}` };
    expect(() => approve(swapped, confirm(swapped))).toThrow();
    expect(approve(first, confirm(first)).state).toBe("approved");
  });
  it("is stable and rejects a non-string claim", () => {
    expect(claimHash("Built X")).toBe(claimHash("Built X"));
    for (const bad of [undefined, null, 5, {}, ["Built X"]]) expect(() => claimHash(bad as never)).toThrow(/claim must be a string/);
  });
});

describe("reviseReceipt cannot be used to rewrite identity or state", () => {
  it("ignores extra properties on the change object", () => {
    const approvedReceipt = approve(validated(base), confirm(base));
    const hostile = { claim: "Built Y", viewHash: "v2", inputsHash: "i2", id: "r2", state: "approved", version: 99, validation: approvedReceipt.validation };
    const edited = reviseReceipt(approvedReceipt, hostile as never);
    expect(edited.id).toBe(approvedReceipt.id);
    expect(edited.state).toBe("suggested");
    expect(edited.version).toBe(approvedReceipt.version + 1);
    expect(edited.validation).toBeNull();
    expect(edited.claim).toBe("Built Y");
  });
  it("rejects a change whose fields are not strings", () => {
    const r = approve(validated(base), confirm(base));
    for (const bad of [{ claim: 5 }, { viewHash: undefined }, { inputsHash: null }]) {
      expect(() => reviseReceipt(r, { claim: "Built Y", viewHash: "v2", inputsHash: "i2", ...bad } as never)).toThrow(/needs a claim/);
    }
  });
});
```

- [ ] **Step 2: Run the test(s) to verify they fail**

Run: `npm test --workspace @truthboard/core -- receipt-state.test.ts`
Expected: FAIL, the test files cannot resolve their `../src/...` modules.

- [ ] **Step 3: Write the implementation**

Create `packages/core/src/receipt-state.ts`:

```ts
import { createHash } from "node:crypto";
import { assertVersion, nextVersion } from "./versions";

export type ReceiptState = "suggested" | "approved" | "rejected" | "withdrawn" | "invalidated";

/** SHA-256 of the claim text, binding a validation to the exact claim it checked. */
export function claimHash(claim: string): string {
  if (typeof claim !== "string") throw new Error("claim must be a string");
  // JSON.stringify escapes unpaired surrogates, so claims that plain UTF-8 encoding would conflate stay distinct.
  return createHash("sha256").update(JSON.stringify(claim)).digest("hex");
}

/** Result of server-side citation validation, bound to one receipt, version, claim and input set. */
export interface ReceiptValidation {
  receiptId: string;
  receiptVersion: number;
  claimHash: string;
  inputsHash: string;
}

export interface ReceiptRecord {
  id: string;
  version: number;
  state: ReceiptState;
  claim: string;
  /** Hash of the exact redacted view the candidate previews and approves. */
  viewHash: string;
  /** Hash of the supporting inputs: excerpt ids, snapshot hashes, evidence dates, support mode. */
  inputsHash: string;
  validation: ReceiptValidation | null;
}

export type ApprovalChannel = "ui" | "mcp" | "system";

export interface ApprovalConfirmation {
  /**
   * MUST be derived by the server from the authenticated session type, never read from a
   * request body, header or tool argument.
   */
  channel: ApprovalChannel;
  receiptId: string;
  receiptVersion: number;
  /** The server-computed hash of the redacted view the candidate actually confirmed. */
  viewHash: string;
}

function validationMatches(r: ReceiptRecord, v: ReceiptValidation): boolean {
  return (
    v.receiptId === r.id &&
    v.receiptVersion === r.version &&
    v.claimHash === claimHash(r.claim) &&
    v.inputsHash === r.inputsHash
  );
}

function requireState(r: ReceiptRecord, allowed: ReceiptState[], action: string): void {
  if (!allowed.includes(r.state)) {
    throw new Error(`cannot ${action} a receipt in state ${r.state}`);
  }
}

/** Server-side citation validation passed for this exact version and input set. */
export function recordValidation(r: ReceiptRecord, validation: ReceiptValidation): ReceiptRecord {
  assertVersion(r.version, "receipt version");
  requireState(r, ["suggested"], "validate");
  if (!validationMatches(r, validation)) {
    throw new Error("validation does not match this receipt, version, claim and inputs");
  }
  return { ...r, validation };
}

/**
 * Approval needs: first-party UI, a confirmation bound to this receipt id, version and redacted
 * view, AND a passed citation validation for this exact version and inputs (spec 4, 10).
 */
export function approve(r: ReceiptRecord, c: ApprovalConfirmation): ReceiptRecord {
  assertVersion(r.version, "receipt version");
  requireState(r, ["suggested"], "approve");
  if (c.channel !== "ui") throw new Error("approval requires first-party UI");
  if (c.receiptId !== r.id || c.receiptVersion !== r.version) {
    throw new Error("confirmation is bound to a different receipt version");
  }
  if (c.viewHash !== r.viewHash) throw new Error("confirmation does not match the current redacted view");
  if (r.validation === null || !validationMatches(r, r.validation)) {
    throw new Error("receipt has not passed citation validation");
  }
  return { ...r, state: "approved" };
}

export function reject(r: ReceiptRecord): ReceiptRecord {
  requireState(r, ["suggested"], "reject");
  return { ...r, state: "rejected" };
}

export function withdraw(r: ReceiptRecord): ReceiptRecord {
  requireState(r, ["approved"], "withdraw");
  return { ...r, state: "withdrawn" };
}

export function invalidate(r: ReceiptRecord): ReceiptRecord {
  requireState(r, ["suggested", "approved"], "invalidate");
  return { ...r, state: "invalidated" };
}

export interface ReceiptChange {
  claim: string;
  viewHash: string;
  inputsHash: string;
}

/**
 * Any change to the claim, the redacted view, or the supporting inputs (dates, support mode,
 * excerpts) creates a NEW version in `suggested` with validation cleared (spec 4).
 */
export function reviseReceipt(r: ReceiptRecord, change: ReceiptChange): ReceiptRecord {
  assertVersion(r.version, "receipt version");
  for (const field of [change.claim, change.viewHash, change.inputsHash]) {
    if (typeof field !== "string") throw new Error("a receipt change needs a claim, viewHash and inputsHash string");
  }
  if (change.claim === r.claim && change.viewHash === r.viewHash && change.inputsHash === r.inputsHash) {
    throw new Error("no change");
  }
  // Assign the three changeable fields explicitly: extra properties on `change` (an id, a state, a validation)
  // must never overwrite the receipt's identity or skip the reset to an unvalidated, suggested new version.
  return {
    ...r,
    claim: change.claim,
    viewHash: change.viewHash,
    inputsHash: change.inputsHash,
    version: nextVersion(r.version, "receipt version"),
    state: "suggested",
    validation: null,
  };
}

/** Only approved receipts are ever scored or shown to recruiters. */
export function isScorable(r: ReceiptRecord): boolean {
  return r.state === "approved";
}
```

- [ ] **Step 4: Run the test(s) and the typecheck to verify they pass**

Run: `npm test --workspace @truthboard/core -- receipt-state.test.ts && npm run typecheck --workspace @truthboard/core`
Expected: every test PASSES; typecheck prints nothing and exits 0.

- [ ] **Step 5: Quick mutation check**

Copy the file (`cp packages/core/src/receipt-state.ts /tmp/receipt-state.ts.bak`), delete ONE guard clause the tests are meant to protect, run the test file(s), confirm at least one test FAILS, then copy the backup back and rerun to confirm green. (Task 10 runs the full systematic sweep; this catches an obviously toothless test early.)

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/receipt-state.ts packages/core/test/receipt-state.test.ts
git commit -m "feat(core): receipt state machine with validation-gated, first-party-only approval"
```

- [ ] **Step: Codex review (loop until clean)**

Run: `scripts/codex-review.sh "approval impossible without a validation bound to this receipt's id, version, claim and inputs (no cross-receipt or cross-claim replay), agents (mcp) can never approve, confirmation bound to receipt id, version and view hash, unsafe integer versions rejected, any claim/view/inputs change creates a new stored unvalidated version" "$(cat .git/task-base-t5)"`
Expected: exit code 0 and first line `CLEAN`. Exit 1 means findings: fix every one (or write down in the commit message why a finding is wrong), commit, and rerun the SAME command. It reviews the cumulative diff since the task began, so each rerun covers the original work plus all fixes. Exit 2 means the review itself failed (read the diagnostics path it prints); fix the cause and rerun. A task is not done until this exits 0.

### Task 6: Compliance eligibility gate

**Spec:** 8.1a (runtime compliance gate, fails closed, federal baseline), 2 (phased launch), legal research note (waiting periods, scoped evidence)

**Files:**
- Create: `packages/core/src/eligibility.ts`
- Create: `packages/core/test/eligibility.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `decideEligibility(input): EligibilityDecision` (bound to candidate, job and activity, with `rulesVersion` and `nextExpiry`), types `GeoPoint`, `LocalityStatus` (a list of canonical locality ids, so overlapping jurisdictions work), `Location`, `Applicability` (counsel-reviewed coverage per state; an unreviewed state denies), `RequiredPrerequisite` (optionally limited to some activities and, per obligation, to some trigger locations via `triggeredBy`), `JurisdictionRules` (sign-off for a jurisdiction; being touched through any location requires it), `PrerequisiteEvidence` (with a monotonic `revision`: the highest revision is authoritative, so a later revocation supersedes earlier satisfaction), `Activity`, `US_STATE_CODES`. Waiting periods are a future `effectiveFrom`. Task 7 consumes `EligibilityDecision` and `Activity`.

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t6`

- [ ] **Step 1: Write the failing test(s)**

Create `packages/core/test/eligibility.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  decideEligibility,
  type Applicability,
  type EligibilityInput,
  type GeoPoint,
  type Location,
  type PrerequisiteEvidence,
} from "../src/eligibility";

const now = new Date("2026-11-05T00:00:00Z");
const pt = (state: string, ids: string[] = [], country = "US"): GeoPoint => ({
  country,
  state,
  localities: { status: "resolved", ids },
});
const unknownPt = (state: string): GeoPoint => ({ country: "US", state, localities: { status: "unknown" } });
const loc = (...points: GeoPoint[]): Location => ({ resolution: "resolved", points });
const applicability: Applicability = {
  version: "a1",
  reviewedStates: { TX: [], CA: [], NY: ["NYC", "NYS_COUNTY"], WA: [] },
};
const ev = (over: Partial<PrerequisiteEvidence> = {}): PrerequisiteEvidence => ({
  name: "notice",
  scopeKey: "US-TX",
  candidateId: "k1",
  jobId: null,
  version: "1",
  revision: 1,
  satisfied: true,
  effectiveFrom: new Date("2026-01-01T00:00:00Z"),
  expiresAt: null,
  ...over,
});
const notice = (subject: "candidate" | "global" | "job" | "pair" = "candidate", extra: object = {}) => ({
  name: "notice",
  version: "1",
  subject,
  ...extra,
});
const signedOff = {
  US: { version: "fed-1", prerequisites: [] },
  "US-TX": { version: "tx-1", prerequisites: [notice()] },
};
const input = (over: Partial<EligibilityInput> = {}): EligibilityInput => ({
  candidateId: "k1",
  jobId: "j1",
  activity: "display",
  candidate: loc(pt("TX")),
  job: loc(pt("TX")),
  employerNexus: loc(pt("TX")),
  applicability,
  signedOff,
  evidence: [ev()],
  now,
  ...over,
});
/** Every denial must set allowed:false (and null rulesVersion/nextExpiry), never just carry reasons. */
const reasons = (over: Partial<EligibilityInput>) => {
  const d = decideEligibility(input(over));
  expect(d.allowed, `allowed must be ${d.reasons.length === 0} when reasons are ${JSON.stringify(d.reasons)}`).toBe(d.reasons.length === 0);
  if (!d.allowed) {
    expect(d.rulesVersion).toBeNull();
    expect(d.nextExpiry).toBeNull();
  }
  return d.reasons;
};

describe("baseline and binding", () => {
  it("allows a signed-off jurisdiction with satisfied scoped prerequisites", () => {
    const d = decideEligibility(input());
    expect(d).toMatchObject({ allowed: true, reasons: [], candidateId: "k1", jobId: "j1", activity: "display" });
    expect(d.rulesVersion).toMatch(/^[0-9a-f]{16}$/);
    expect(d.nextExpiry).toBeNull();
  });
  it("always requires the federal baseline, and evaluates its prerequisites", () => {
    expect(reasons({ signedOff: { "US-TX": signedOff["US-TX"] } })).toContain("jurisdiction_not_signed_off:US");
    const fed = { ...signedOff, US: { version: "fed-1", prerequisites: [{ name: "fcra", version: "1", subject: "global" as const }] } };
    expect(reasons({ signedOff: fed })).toEqual(["prerequisite_missing:fcra@US"]);
    const ok = decideEligibility(input({ signedOff: fed, evidence: [ev(), ev({ name: "fcra", scopeKey: "US", candidateId: null })] }));
    expect(ok.allowed).toBe(true);
  });
  it("changes the rules fingerprint when a rule or applicability version changes", () => {
    const a = decideEligibility(input());
    const b = decideEligibility(input({ signedOff: { ...signedOff, "US-TX": { ...signedOff["US-TX"], version: "tx-2" } } }));
    const c = decideEligibility(input({ applicability: { ...applicability, version: "a2" } }));
    expect(new Set([a.rulesVersion, b.rulesVersion, c.rulesVersion]).size).toBe(3);
  });
  it("rejects an invalid now", () => {
    expect(reasons({ now: new Date("nope") })).toEqual(["invalid_now"]);
  });
  it("binds the decision to the candidate, job and activity", () => {
    expect(decideEligibility(input({ activity: "reveal", jobId: "j9" }))).toMatchObject({ candidateId: "k1", jobId: "j9", activity: "reveal" });
  });
});

describe("the rules fingerprint identifies WHICH jurisdictions and versions applied", () => {
  const twoStates = {
    US: { version: "fed-1", prerequisites: [] },
    "US-TX": { version: "v1", prerequisites: [] },
    "US-CA": { version: "v1", prerequisites: [] },
  };
  const all = (state: string) => ({ candidate: loc(pt(state)), job: loc(pt(state)), employerNexus: loc(pt(state)), signedOff: twoStates, evidence: [] });
  it("different jurisdictions that reuse the same version label get different fingerprints", () => {
    const tx = decideEligibility(input(all("TX")));
    const ca = decideEligibility(input(all("CA")));
    expect(tx.allowed && ca.allowed).toBe(true);
    expect(tx.rulesVersion).not.toBe(ca.rulesVersion);
  });
  it("version labels containing the old delimiters cannot make two rule sets share a fingerprint", () => {
    const withVersions = (fed: string, tx: string) =>
      decideEligibility(input({ ...all("TX"), signedOff: { ...twoStates, US: { version: fed, prerequisites: [] }, "US-TX": { version: tx, prerequisites: [] } } }));
    const a = withVersions("fed-1|US-TX=tx-2", "tx-1");
    const b = withVersions("fed-1", "tx-2|US-TX=tx-1");
    expect(a.allowed && b.allowed).toBe(true);
    expect(a.rulesVersion).not.toBe(b.rulesVersion);
    const c = withVersions('fed-1","US-TX","tx-2', "tx-1");
    expect(new Set([a.rulesVersion, b.rulesVersion, c.rulesVersion]).size).toBe(3);
  });
  it("the applicability version is part of the fingerprint and cannot be traded against a rule version", () => {
    const base = all("TX");
    const a = decideEligibility(input({ ...base, applicability: { ...input(base).applicability, version: "a|US=fed-1" } }));
    const b = decideEligibility(input({ ...base, applicability: { ...input(base).applicability, version: "a" } }));
    expect(a.rulesVersion).not.toBe(b.rulesVersion);
  });
  it("a change to the FEDERAL baseline version changes the fingerprint", () => {
    const a = decideEligibility(input(all("TX")));
    const b = decideEligibility(input({ ...all("TX"), signedOff: { ...twoStates, US: { version: "fed-2", prerequisites: [] } } }));
    expect(a.rulesVersion).not.toBe(b.rulesVersion);
  });
  it("evidence at revision zero is accepted", () => {
    expect(decideEligibility(input({ evidence: [ev({ revision: 0 })] })).allowed).toBe(true);
  });
});

describe("a denial really denies", () => {
  it("every kind of denial returns allowed:false with no fingerprint and no expiry", () => {
    const denied = [
      input({ now: new Date("nope") }),
      input({ job: { resolution: "unresolved" } }),
      input({ job: loc(pt("FL")) }),
      input({ job: loc(pt("WA")) }),
      input({ evidence: [] }),
      input({ evidence: [ev({ expiresAt: new Date("2026-01-01T00:00:00Z") })] }),
      input({ signedOff: { "US-TX": signedOff["US-TX"] } }),
    ];
    for (const i of denied) {
      expect(decideEligibility(i)).toMatchObject({ allowed: false, rulesVersion: null, nextExpiry: null });
      expect(decideEligibility(i).reasons.length).toBeGreaterThan(0);
    }
  });
  it("an allowed decision has allowed:true, no reasons and a fingerprint", () => {
    expect(decideEligibility(input())).toMatchObject({ allowed: true, reasons: [] });
  });
});

describe("location resolution and coverage fail closed", () => {
  it("denies unresolved and conflicting locations for the candidate, job or employer nexus", () => {
    const tag = { candidate: "candidate", job: "job", employerNexus: "nexus" } as const;
    for (const label of ["candidate", "job", "employerNexus"] as const) {
      expect(reasons({ [label]: { resolution: "unresolved" } })).toContain(`location_unresolved:${tag[label]}`);
      expect(reasons({ [label]: { resolution: "conflicting" } })).toContain(`location_conflicting:${tag[label]}`);
    }
  });
  it("denies an empty point list, non-U.S. country and invalid state", () => {
    expect(reasons({ job: loc() })).toContain("location_empty:job");
    expect(reasons({ candidate: loc(pt("TX", [], "CA")) })).toContain("non_us_location:candidate");
    expect(reasons({ job: loc(pt("ON")) })).toContain("invalid_state:job");
  });
  it("denies a state whose coverage counsel has not reviewed, even if it is a valid state", () => {
    expect(reasons({ job: loc(pt("FL")) })).toContain("coverage_unreviewed:US-FL");
  });
  it("requires every state of a multi-location or remote role, and the employer nexus", () => {
    expect(reasons({ job: loc(pt("TX"), pt("CA")) })).toContain("jurisdiction_not_signed_off:US-CA");
    expect(reasons({ employerNexus: loc(pt("CA")) })).toContain("jurisdiction_not_signed_off:US-CA");
  });
  it("denies a state that is reviewed but not signed off (phased launch)", () => {
    expect(reasons({ job: loc(pt("WA")) })).toContain("jurisdiction_not_signed_off:US-WA");
  });
});

describe("localities with their own rules", () => {
  const ny = { ...signedOff, "US-NY": { version: "ny-1", prerequisites: [] } };
  const nycRules = { version: "nyc-1", prerequisites: [{ name: "bias_audit", version: "2026", subject: "global" as const }] };
  const audit = (over: Partial<PrerequisiteEvidence> = {}) =>
    ev({ name: "bias_audit", scopeKey: "US-NY-NYC", candidateId: null, version: "2026", expiresAt: new Date("2027-01-01T00:00:00Z"), ...over });

  it("an unknown locality in a state that has locality rules is denied; in one that has none it is fine", () => {
    expect(reasons({ signedOff: ny, job: loc(unknownPt("NY")) })).toContain("locality_unknown:US-NY");
    expect(decideEligibility(input({ job: loc(unknownPt("TX")) })).allowed).toBe(true);
  });
  it("a point resolved outside every rule-bearing locality needs only the state", () => {
    const d = decideEligibility(input({ signedOff: ny, candidate: loc(pt("NY")), job: loc(pt("NY")), employerNexus: loc(pt("NY")), evidence: [] }));
    expect(d.allowed).toBe(true);
  });
  it("a canonical locality id requires that locality to be signed off", () => {
    expect(reasons({ signedOff: ny, job: loc(pt("NY", ["NYC"])) })).toContain("jurisdiction_not_signed_off:US-NY-NYC");
  });
  it("a non-canonical or unlisted locality id is denied, never ignored", () => {
    expect(reasons({ signedOff: ny, job: loc(pt("NY", ["New York City"])) })).toContain("locality_invalid:US-NY");
    expect(reasons({ job: loc(pt("TX", ["AUSTIN"])) })).toContain("locality_invalid:US-TX");
  });
  it("a point in overlapping localities requires every one of them", () => {
    const both = { ...ny, "US-NY-NYC": nycRules };
    const r = reasons({ signedOff: both, job: loc(pt("NY", ["NYC", "NYS_COUNTY"])), evidence: [ev(), audit()] });
    expect(r).toContain("jurisdiction_not_signed_off:US-NY-NYS_COUNTY");
    const all = { ...both, "US-NY-NYS_COUNTY": { version: "c-1", prerequisites: [] } };
    expect(decideEligibility(input({ signedOff: all, job: loc(pt("NY", ["NYC", "NYS_COUNTY"])), evidence: [ev(), audit()] })).allowed).toBe(true);
  });
  it("a signed-off locality with its prerequisites is allowed and reports the expiry", () => {
    const d = decideEligibility(input({ signedOff: { ...ny, "US-NY-NYC": nycRules }, job: loc(pt("NY", ["NYC"])), evidence: [ev(), audit()] }));
    expect(d.allowed).toBe(true);
    expect(d.nextExpiry).toEqual(new Date("2027-01-01T00:00:00Z"));
  });
});

describe("conditional applicability is per obligation, within one jurisdiction", () => {
  const ny = { ...signedOff, "US-NY": { version: "ny-1", prerequisites: [] } };
  const rule = (name: string, triggeredBy: ("candidate" | "job" | "nexus")[]) => ({ name, version: "1", subject: "global" as const, triggeredBy });
  const nyc = {
    version: "nyc-1",
    prerequisites: [rule("audit_a", ["candidate"]), rule("audit_b", ["job"]), rule("audit_c", ["nexus"])],
  };
  const signed = { ...ny, "US-NY-NYC": nyc };
  const evid = (name: string) => ev({ name, scopeKey: "US-NY-NYC", candidateId: null });
  const tx = loc(pt("TX"));
  const inNyc = loc(pt("NY", ["NYC"]));

  it("only the obligations whose trigger location touches the jurisdiction are required", () => {
    expect(reasons({ signedOff: signed, candidate: inNyc, job: tx, employerNexus: tx, evidence: [ev()] })).toEqual(["prerequisite_missing:audit_a@US-NY-NYC"]);
    expect(reasons({ signedOff: signed, candidate: tx, job: inNyc, employerNexus: tx, evidence: [ev()] })).toEqual(["prerequisite_missing:audit_b@US-NY-NYC"]);
    expect(reasons({ signedOff: signed, candidate: tx, job: tx, employerNexus: inNyc, evidence: [ev()] })).toEqual(["prerequisite_missing:audit_c@US-NY-NYC"]);
  });
  it("satisfying only the triggered obligation is enough; the untriggered ones are not needed", () => {
    expect(decideEligibility(input({ signedOff: signed, candidate: tx, job: inNyc, employerNexus: tx, evidence: [ev(), evid("audit_b")] })).allowed).toBe(true);
    expect(decideEligibility(input({ signedOff: signed, candidate: inNyc, job: tx, employerNexus: tx, evidence: [ev(), evid("audit_a")] })).allowed).toBe(true);
  });
  it("touching the jurisdiction through several locations requires each corresponding obligation", () => {
    expect(
      reasons({ signedOff: signed, candidate: inNyc, job: inNyc, employerNexus: tx, evidence: [ev()] }),
    ).toEqual(["prerequisite_missing:audit_a@US-NY-NYC", "prerequisite_missing:audit_b@US-NY-NYC"]);
  });
  describe("an obligation triggered by SEVERAL locations applies if ANY of them touches the jurisdiction", () => {
    const either = { ...ny, "US-NY-NYC": { version: "nyc-1", prerequisites: [rule("audit_ab", ["candidate", "job"])] } };
    const miss = ["prerequisite_missing:audit_ab@US-NY-NYC"];
    it("candidate only, job only, and both all require it", () => {
      expect(reasons({ signedOff: either, candidate: inNyc, job: tx, employerNexus: tx, evidence: [ev()] })).toEqual(miss);
      expect(reasons({ signedOff: either, candidate: tx, job: inNyc, employerNexus: tx, evidence: [ev()] })).toEqual(miss);
      expect(reasons({ signedOff: either, candidate: inNyc, job: inNyc, employerNexus: tx, evidence: [ev()] })).toEqual(miss);
    });
    it("neither (only the employer nexus touches it) does not require it", () => {
      expect(decideEligibility(input({ signedOff: either, candidate: tx, job: tx, employerNexus: inNyc, evidence: [ev()] })).allowed).toBe(true);
    });
  });
  it("an obligation without triggeredBy applies through any location", () => {
    const any = { ...ny, "US-NY-NYC": { version: "nyc-1", prerequisites: [{ name: "audit_x", version: "1", subject: "global" as const }] } };
    for (const where of ["candidate", "job", "employerNexus"] as const) {
      expect(reasons({ signedOff: any, [where]: inNyc, evidence: [ev()] }), where).toEqual(["prerequisite_missing:audit_x@US-NY-NYC"]);
    }
  });
  it("sign-off is required whenever the jurisdiction is touched, even if no obligation is triggered", () => {
    expect(reasons({ job: loc(pt("CA")), evidence: [ev()] })).toContain("jurisdiction_not_signed_off:US-CA");
    expect(reasons({ employerNexus: loc(pt("CA")) })).toContain("jurisdiction_not_signed_off:US-CA");
  });
  it("a prerequisite limited to some activities is skipped for others", () => {
    const rules = { ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice("candidate", { activities: ["evaluate", "display"] })] } };
    expect(decideEligibility(input({ signedOff: rules, activity: "reveal", evidence: [] })).allowed).toBe(true);
    expect(reasons({ signedOff: rules, activity: "evaluate", evidence: [] })).toEqual(["prerequisite_missing:notice@US-TX"]);
    expect(reasons({ signedOff: rules, activity: "display", evidence: [] })).toEqual(["prerequisite_missing:notice@US-TX"]);
  });
});

describe("prerequisite evidence is scoped, versioned, effective, unexpired and authoritative", () => {
  const tag = "notice@US-TX";
  it("missing evidence is denied", () => {
    expect(reasons({ evidence: [] })).toEqual([`prerequisite_missing:${tag}`]);
  });
  it("evidence for another candidate, scope or name does not satisfy it", () => {
    expect(reasons({ evidence: [ev({ candidateId: "k2" })] })).toEqual([`prerequisite_missing:${tag}`]);
    expect(reasons({ evidence: [ev({ scopeKey: "US-CA" })] })).toEqual([`prerequisite_missing:${tag}`]);
    expect(reasons({ evidence: [ev({ name: "other" })] })).toEqual([`prerequisite_missing:${tag}`]);
  });
  it("one piece of evidence cannot satisfy two different requirements", () => {
    const two = { ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice(), { name: "consent", version: "1", subject: "candidate" as const }] } };
    expect(reasons({ signedOff: two })).toEqual(["prerequisite_missing:consent@US-TX"]);
  });
  it("subject kinds: global, job, and pair (the pair needs BOTH the candidate and the job to match)", () => {
    const rules = (subject: "global" | "job" | "pair") => ({ ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice(subject)] } });
    const miss = [`prerequisite_missing:${tag}`];
    expect(decideEligibility(input({ signedOff: rules("global"), evidence: [ev({ candidateId: null })] })).allowed).toBe(true);
    expect(reasons({ signedOff: rules("global"), evidence: [ev()] })).toEqual(miss);
    expect(decideEligibility(input({ signedOff: rules("job"), evidence: [ev({ candidateId: null, jobId: "j1" })] })).allowed).toBe(true);
    expect(reasons({ signedOff: rules("job"), evidence: [ev({ candidateId: null, jobId: "j2" })] })).toEqual(miss);
    expect(decideEligibility(input({ signedOff: rules("pair"), evidence: [ev({ jobId: "j1" })] })).allowed).toBe(true);
    expect(reasons({ signedOff: rules("pair"), evidence: [ev({ jobId: "j2" })] })).toEqual(miss);
    expect(reasons({ signedOff: rules("pair"), evidence: [ev({ candidateId: "k2", jobId: "j1" })] })).toEqual(miss);
    expect(reasons({ signedOff: rules("pair"), evidence: [ev({ candidateId: null, jobId: "j1" })] })).toEqual(miss);
  });
  describe("each subject constraint is enforced on its own (every other field valid)", () => {
    const rules = (subject: "global" | "candidate" | "job" | "pair") => ({ ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice(subject)] } });
    const miss = [`prerequisite_missing:${tag}`];
    it("global evidence must have BOTH ids null: job-scoped, candidate-scoped and pair evidence do not satisfy it", () => {
      expect(reasons({ signedOff: rules("global"), evidence: [ev({ candidateId: null, jobId: "j1" })] })).toEqual(miss);
      expect(reasons({ signedOff: rules("global"), evidence: [ev({ candidateId: "k1", jobId: null })] })).toEqual(miss);
      expect(reasons({ signedOff: rules("global"), evidence: [ev({ candidateId: "k1", jobId: "j1" })] })).toEqual(miss);
    });
    it("candidate evidence must have a null job: pair evidence for the same candidate does not satisfy it", () => {
      expect(reasons({ signedOff: rules("candidate"), evidence: [ev({ candidateId: "k1", jobId: "j1" })] })).toEqual(miss);
      expect(reasons({ signedOff: rules("candidate"), evidence: [ev({ candidateId: null, jobId: null })] })).toEqual(miss);
    });
    it("job evidence must have a null candidate: pair evidence for the same job does not satisfy it", () => {
      expect(reasons({ signedOff: rules("job"), evidence: [ev({ candidateId: "k1", jobId: "j1" })] })).toEqual(miss);
      expect(reasons({ signedOff: rules("job"), evidence: [ev({ candidateId: null, jobId: null })] })).toEqual(miss);
    });
  });
  it("a different obligation version, or unsatisfied evidence, is denied", () => {
    expect(reasons({ evidence: [ev({ version: "0" })] })).toEqual([`prerequisite_version_mismatch:${tag}`]);
    expect(reasons({ evidence: [ev({ satisfied: false })] })).toEqual([`prerequisite_unsatisfied:${tag}`]);
  });
  it("a waiting period (future effectiveFrom) is denied until it passes", () => {
    const e = ev({ effectiveFrom: new Date("2026-11-19T00:00:00Z") });
    expect(reasons({ evidence: [e] })).toEqual([`prerequisite_not_yet_effective:${tag}`]);
    expect(decideEligibility(input({ evidence: [e], now: new Date("2026-11-19T00:00:00Z") })).allowed).toBe(true);
  });
  it("expired evidence is denied: strictly before now and exactly at now", () => {
    expect(reasons({ evidence: [ev({ expiresAt: new Date("2026-11-04T00:00:00Z") })] })).toEqual([`prerequisite_expired:${tag}`]);
    expect(reasons({ evidence: [ev({ expiresAt: now })] })).toEqual([`prerequisite_expired:${tag}`]);
    expect(decideEligibility(input({ evidence: [ev({ expiresAt: new Date("2026-11-05T00:00:01Z") })] })).allowed).toBe(true);
  });
  it("an invalid timestamp or revision is denied, never treated as valid", () => {
    expect(reasons({ evidence: [ev({ expiresAt: new Date("nope") })] })).toEqual([`prerequisite_invalid_timestamp:${tag}`]);
    expect(reasons({ evidence: [ev({ effectiveFrom: new Date("nope") })] })).toEqual([`prerequisite_invalid_timestamp:${tag}`]);
    for (const revision of [-1, 1.5, NaN, 2 ** 53]) {
      expect(reasons({ evidence: [ev({ revision })] }), String(revision)).toEqual([`prerequisite_invalid_revision:${tag}`]);
    }
  });

  describe("the highest revision is authoritative: later revocation supersedes earlier satisfaction", () => {
    it("an older satisfied record plus a newer unsatisfied one is DENIED", () => {
      expect(reasons({ evidence: [ev({ revision: 1 }), ev({ revision: 2, satisfied: false })] })).toEqual([`prerequisite_unsatisfied:${tag}`]);
      expect(reasons({ evidence: [ev({ revision: 2, satisfied: false }), ev({ revision: 1 })] })).toEqual([`prerequisite_unsatisfied:${tag}`]);
    });
    it("an older unsatisfied record plus a newer satisfied one is allowed", () => {
      expect(decideEligibility(input({ evidence: [ev({ revision: 1, satisfied: false }), ev({ revision: 2 })] })).allowed).toBe(true);
    });
    it("a newer record with an expired or not-yet-effective status wins over an older valid one", () => {
      expect(reasons({ evidence: [ev({ revision: 1 }), ev({ revision: 2, expiresAt: new Date("2026-01-01T00:00:00Z") })] })).toEqual([`prerequisite_expired:${tag}`]);
      expect(reasons({ evidence: [ev({ revision: 1 }), ev({ revision: 2, effectiveFrom: new Date("2027-01-01T00:00:00Z") })] })).toEqual([`prerequisite_not_yet_effective:${tag}`]);
    });
    it("a newer record for a different obligation version wins (and is judged on its own version)", () => {
      expect(reasons({ evidence: [ev({ revision: 1 }), ev({ revision: 2, version: "2" })] })).toEqual([`prerequisite_version_mismatch:${tag}`]);
    });
    it("identical duplicates at the same top revision are fine", () => {
      expect(decideEligibility(input({ evidence: [ev({ revision: 2 }), ev({ revision: 2 })] })).allowed).toBe(true);
    });
    describe("two records at the same top revision that differ in exactly ONE field are a conflict, in either order", () => {
      const conflict = [`prerequisite_conflicting_records:${tag}`];
      const dated = new Date("2027-01-01T00:00:00Z");
      const cases: [string, Partial<PrerequisiteEvidence>, Partial<PrerequisiteEvidence>][] = [
        ["obligation version", {}, { version: "2" }],
        ["satisfied", {}, { satisfied: false }],
        ["effectiveFrom", {}, { effectiveFrom: new Date("2026-02-01T00:00:00Z") }],
        ["expiresAt: null versus a date", {}, { expiresAt: dated }],
        ["expiresAt: two different dates", { expiresAt: dated }, { expiresAt: new Date("2027-02-01T00:00:00Z") }],
      ];
      for (const [name, a, b] of cases) {
        it(`differs only in ${name}`, () => {
          expect(reasons({ evidence: [ev({ revision: 2, ...a }), ev({ revision: 2, ...b })] })).toEqual(conflict);
          expect(reasons({ evidence: [ev({ revision: 2, ...b }), ev({ revision: 2, ...a })] })).toEqual(conflict);
        });
      }
    });
  });

  it("reports the EARLIEST expiry among the requirements' authoritative evidence", () => {
    const two = { ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice(), { name: "consent", version: "1", subject: "candidate" as const }] } };
    const soon = new Date("2026-12-01T00:00:00Z");
    const later = new Date("2027-06-01T00:00:00Z");
    const a = decideEligibility(input({ signedOff: two, evidence: [ev({ expiresAt: soon }), ev({ name: "consent", expiresAt: later })] }));
    const b = decideEligibility(input({ signedOff: two, evidence: [ev({ expiresAt: later }), ev({ name: "consent", expiresAt: soon })] }));
    expect(a.nextExpiry).toEqual(soon);
    expect(b.nextExpiry).toEqual(soon);
  });
});
```

- [ ] **Step 2: Run the test(s) to verify they fail**

Run: `npm test --workspace @truthboard/core -- eligibility.test.ts`
Expected: FAIL, the test files cannot resolve their `../src/...` modules.

- [ ] **Step 3: Write the implementation**

Create `packages/core/src/eligibility.ts`:

```ts
import { createHash } from "node:crypto";

export const US_STATE_CODES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "),
);

/**
 * Canonical ids of every locality that has its own rules and contains the point (a point can
 * sit in overlapping jurisdictions, e.g. a city and a county). `ids: []` means "resolved: in none".
 */
export type LocalityStatus = { status: "resolved"; ids: string[] } | { status: "unknown" };

export interface GeoPoint {
  country: string;
  state: string;
  localities: LocalityStatus;
}

/** `unresolved` and `conflicting` always deny. */
export type Location =
  | { resolution: "resolved"; points: GeoPoint[] }
  | { resolution: "unresolved" }
  | { resolution: "conflicting" };

export type LocationLabel = "candidate" | "job" | "nexus";
const ALL_LABELS: LocationLabel[] = ["candidate", "job", "nexus"];

/**
 * Counsel-versioned coverage. A state that is absent from `reviewedStates` is UNREVIEWED and
 * denies; a state mapped to `[]` was reviewed and has no localities with their own rules.
 */
export interface Applicability {
  version: string;
  reviewedStates: Record<string, string[]>;
}

export type Activity = "evaluate" | "display" | "reveal";

export type PrerequisiteSubject = "global" | "candidate" | "job" | "pair";

export interface RequiredPrerequisite {
  name: string;
  version: string;
  subject: PrerequisiteSubject;
  /** Only required for these activities (default: all). */
  activities?: Activity[];
  /**
   * Only required if the jurisdiction is touched through one of these locations (default: all).
   * Applicability is per obligation: two obligations of one jurisdiction can hinge on different facts.
   */
  triggeredBy?: LocationLabel[];
}

/** A jurisdiction counsel signed off. Being touched through ANY location requires the sign-off. */
export interface JurisdictionRules {
  version: string;
  prerequisites: RequiredPrerequisite[];
}

/**
 * Evidence about one prerequisite. For one (name, scopeKey, subject) the record with the highest
 * `revision` is authoritative: a later revocation or hold supersedes earlier satisfaction.
 */
export interface PrerequisiteEvidence {
  name: string;
  /** Jurisdiction key this evidence relates to: "US", "US-NY", "US-NY-NYC". */
  scopeKey: string;
  candidateId: string | null;
  jobId: string | null;
  version: string;
  /** Monotonic per (name, scopeKey, subject); supersession is by highest revision. */
  revision: number;
  satisfied: boolean;
  /** Waiting periods (e.g. a notice period) are expressed by a future `effectiveFrom`. */
  effectiveFrom: Date;
  expiresAt: Date | null;
}

export interface EligibilityInput {
  candidateId: string;
  jobId: string;
  activity: Activity;
  candidate: Location;
  job: Location;
  /** Where the employer has employees or operations (nexus). */
  employerNexus: Location;
  applicability: Applicability;
  /** Jurisdiction key -> rules, ONLY for jurisdictions counsel signed off. "US" is the federal baseline. */
  signedOff: Record<string, JurisdictionRules>;
  evidence: PrerequisiteEvidence[];
  now: Date;
}

/** A decision bound to one candidate, job and activity, with its next expiry. */
export interface EligibilityDecision {
  allowed: boolean;
  reasons: string[];
  candidateId: string;
  jobId: string;
  activity: Activity;
  /** Fingerprint of the applicability version and rule versions applied; null when denied. */
  rulesVersion: string | null;
  /** Earliest expiry among the authoritative evidence relied on; recompute by then. */
  nextExpiry: Date | null;
}

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const validDate = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());

function subjectMatches(req: PrerequisiteSubject, ev: PrerequisiteEvidence, input: EligibilityInput): boolean {
  switch (req) {
    case "global":
      return ev.candidateId === null && ev.jobId === null;
    case "candidate":
      return ev.candidateId === input.candidateId && ev.jobId === null;
    case "job":
      return ev.jobId === input.jobId && ev.candidateId === null;
    case "pair":
      return ev.candidateId === input.candidateId && ev.jobId === input.jobId;
  }
}

function sameRecord(a: PrerequisiteEvidence, b: PrerequisiteEvidence): boolean {
  return (
    a.version === b.version &&
    a.satisfied === b.satisfied &&
    a.effectiveFrom.getTime() === b.effectiveFrom.getTime() &&
    (a.expiresAt?.getTime() ?? null) === (b.expiresAt?.getTime() ?? null)
  );
}

type Touched = Map<string, Set<LocationLabel>>;

function touch(touched: Touched, key: string, label: LocationLabel): void {
  if (!touched.has(key)) touched.set(key, new Set());
  touched.get(key)!.add(label);
}

function collect(label: LocationLabel, loc: Location, applic: Applicability, touched: Touched, reasons: string[]): void {
  if (loc.resolution !== "resolved") {
    reasons.push(`location_${loc.resolution}:${label}`);
    return;
  }
  if (loc.points.length === 0) {
    reasons.push(`location_empty:${label}`);
    return;
  }
  for (const p of loc.points) {
    if (p.country !== "US") {
      reasons.push(`non_us_location:${label}`);
      continue;
    }
    if (!US_STATE_CODES.has(p.state)) {
      reasons.push(`invalid_state:${label}`);
      continue;
    }
    if (!has(applic.reviewedStates, p.state)) {
      reasons.push(`coverage_unreviewed:US-${p.state}`);
      continue;
    }
    const known = applic.reviewedStates[p.state]!;
    touch(touched, `US-${p.state}`, label);
    if (p.localities.status === "unknown") {
      if (known.length > 0) reasons.push(`locality_unknown:US-${p.state}`);
      continue;
    }
    for (const id of p.localities.ids) {
      if (known.includes(id)) touch(touched, `US-${p.state}-${id}`, label);
      else reasons.push(`locality_invalid:US-${p.state}`);
    }
  }
}

/**
 * Compliance gate (spec 8.1a). Fails CLOSED. The federal baseline ("US") is always required,
 * plus every reviewed state and rule-bearing locality touched by the candidate, the job, or the
 * employer's nexus (each obligation may be limited by `triggeredBy` and `activities`). For each requirement the
 * authoritative (highest-revision) evidence must match the obligation version, be satisfied,
 * already effective (waiting periods) and unexpired.
 */
export function decideEligibility(input: EligibilityInput): EligibilityDecision {
  const base = { candidateId: input.candidateId, jobId: input.jobId, activity: input.activity };
  const deny = (reasons: string[]): EligibilityDecision => ({
    ...base,
    allowed: false,
    reasons: [...new Set(reasons)],
    rulesVersion: null,
    nextExpiry: null,
  });
  if (!validDate(input.now)) return deny(["invalid_now"]);

  const reasons: string[] = [];
  const touched: Touched = new Map([["US", new Set<LocationLabel>(ALL_LABELS)]]);
  collect("candidate", input.candidate, input.applicability, touched, reasons);
  collect("job", input.job, input.applicability, touched, reasons);
  collect("nexus", input.employerNexus, input.applicability, touched, reasons);

  const applied: [string, string][] = [];
  const expiries: Date[] = [];
  for (const key of [...touched.keys()].sort()) {
    const rules = has(input.signedOff, key) ? input.signedOff[key] : undefined;
    if (!rules) {
      reasons.push(`jurisdiction_not_signed_off:${key}`);
      continue;
    }
    const touchedVia = touched.get(key)!;
    applied.push([key, rules.version]);
    for (const req of rules.prerequisites) {
      if (req.activities && !req.activities.includes(input.activity)) continue;
      if (req.triggeredBy && !req.triggeredBy.some((t) => touchedVia.has(t))) continue;
      const tag = `${req.name}@${key}`;
      const matching = input.evidence.filter(
        (ev) => ev.name === req.name && ev.scopeKey === key && subjectMatches(req.subject, ev, input),
      );
      if (matching.length === 0) {
        reasons.push(`prerequisite_missing:${tag}`);
        continue;
      }
      if (matching.some((ev) => !Number.isSafeInteger(ev.revision) || ev.revision < 0)) {
        reasons.push(`prerequisite_invalid_revision:${tag}`);
        continue;
      }
      if (matching.some((ev) => !validDate(ev.effectiveFrom) || (ev.expiresAt !== null && !validDate(ev.expiresAt)))) {
        reasons.push(`prerequisite_invalid_timestamp:${tag}`);
        continue;
      }
      const top = Math.max(...matching.map((ev) => ev.revision));
      const authoritative = matching.filter((ev) => ev.revision === top);
      if (authoritative.some((ev) => !sameRecord(ev, authoritative[0]!))) {
        reasons.push(`prerequisite_conflicting_records:${tag}`);
        continue;
      }
      const ev = authoritative[0]!;
      if (ev.version !== req.version) reasons.push(`prerequisite_version_mismatch:${tag}`);
      else if (!ev.satisfied) reasons.push(`prerequisite_unsatisfied:${tag}`);
      else if (ev.effectiveFrom > input.now) reasons.push(`prerequisite_not_yet_effective:${tag}`);
      else if (ev.expiresAt !== null && ev.expiresAt <= input.now) reasons.push(`prerequisite_expired:${tag}`);
      else if (ev.expiresAt !== null) expiries.push(ev.expiresAt);
    }
  }

  if (reasons.length > 0) return deny(reasons);
  const rulesVersion = createHash("sha256")
    // JSON keeps every version string intact and distinct from its neighbours, whatever characters it contains.
    .update(JSON.stringify([input.applicability.version, applied]))
    .digest("hex")
    .slice(0, 16);
  const nextExpiry = expiries.length ? new Date(Math.min(...expiries.map((d) => d.getTime()))) : null;
  return { ...base, allowed: true, reasons: [], rulesVersion, nextExpiry };
}
```

- [ ] **Step 4: Run the test(s) and the typecheck to verify they pass**

Run: `npm test --workspace @truthboard/core -- eligibility.test.ts && npm run typecheck --workspace @truthboard/core`
Expected: every test PASSES; typecheck prints nothing and exits 0.

- [ ] **Step 5: Quick mutation check**

Copy the file (`cp packages/core/src/eligibility.ts /tmp/eligibility.ts.bak`), delete ONE guard clause the tests are meant to protect, run the test file(s), confirm at least one test FAILS, then copy the backup back and rerun to confirm green. (Task 10 runs the full systematic sweep; this catches an obviously toothless test early.)

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/eligibility.ts packages/core/test/eligibility.test.ts
git commit -m "feat(core): fail-closed, scope-bound compliance eligibility decision"
```

- [ ] **Step: Codex review (loop until clean)**

Run: `scripts/codex-review.sh "fail-closed on unresolved/conflicting/non-U.S. locations, unreviewed coverage and unknown localities, federal baseline always evaluated, employer nexus, obligation-level conditional applicability, scoped and versioned prerequisite evidence (each subject constraint tested on its own) with authoritative-revision supersession (revocation), conflicting records, waiting periods, expiry, invalid timestamps and revisions" "$(cat .git/task-base-t6)"`
Expected: exit code 0 and first line `CLEAN`. Exit 1 means findings: fix every one (or write down in the commit message why a finding is wrong), commit, and rerun the SAME command. It reviews the cumulative diff since the task began, so each rerun covers the original work plus all fixes. Exit 2 means the review itself failed (read the diagnostics path it prints); fix the cause and rerun. A task is not done until this exits 0.

### Task 7: Authorization: employer reads, reveal, candidate self-access

**Spec:** 6.5, 6.6 (read matrix, operation-specific authorization, per-artifact approval), 10

**Files:**
- Create: `packages/core/src/authz.ts`
- Create: `packages/core/test/authz.test.ts`

**Interfaces:**
- Consumes: `EligibilityDecision` and `Activity` from Task 6 (the decision must be bound to the candidate and job, match the activity, and be unexpired); `isVersion` from Task 4 (artifact versions must be safe integers).
- Produces: `decideEmployerRead(req)`, `decideCandidateSelfAccess(actor, candidate)`, `decideReveal(req): RevealDecision` (with `consumesQuota`), types `Actor`, `CompanyCtx`, `JobCtx`, `CandidateCtx`, `Grant`, `ArtifactRef`, `ArtifactApproval`, `Decision`. Every route, subscription and MCP tool in later plans must call these before returning candidate data; `ArtifactApproval` is loaded from storage by a trusted adapter, never from request input.

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t7`

- [ ] **Step 1: Write the failing test(s)**

Create `packages/core/test/authz.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  decideCandidateSelfAccess,
  decideEmployerRead,
  decideReveal,
  type EmployerReadRequest,
  type RevealRequest,
} from "../src/authz";
import { decideEligibility, type Activity, type EligibilityDecision, type EligibilityInput } from "../src/eligibility";

const now = new Date("2026-11-05T00:00:00Z");
const elig = (activity: Activity, over: Partial<EligibilityDecision> = {}): EligibilityDecision => ({
  allowed: true,
  reasons: [],
  candidateId: "k1",
  jobId: "j1",
  activity,
  rulesVersion: "rv1",
  nextExpiry: null,
  ...over,
});
const ctx = () => ({
  actor: { userId: "u1", companyId: "c1", role: "recruiter" as const, active: true },
  company: { id: "c1", status: "approved" as const, domainVerified: true },
  job: { id: "j1", companyId: "c1", status: "open" as const },
  candidate: { id: "k1", userId: "ku", visible: true, deleted: false, blockedCompanyIds: [] as string[] },
  now,
});
const masked = (): EmployerReadRequest => ({ ...ctx(), eligibility: elig("display"), resource: "masked_evidence" });
const grant = { active: true, recruiterId: "u1", companyId: "c1", jobId: "j1", candidateId: "k1" };
const reasonOf = (r: { allow: boolean; reason?: string }) => (r.allow ? "allowed" : r.reason);

describe("decideEmployerRead: masked evidence", () => {
  it("allows an active recruiter of an approved company on an open job", () => {
    expect(decideEmployerRead(masked())).toEqual({ allow: true });
  });

  const cases: [string, (r: EmployerReadRequest) => void, string][] = [
    ["removed member", (r) => (r.actor.active = false), "actor_inactive"],
    ["viewer role", (r) => (r.actor.role = "viewer"), "role_not_permitted"],
    ["other company's member", (r) => (r.actor.companyId = "c2"), "actor_not_in_company"],
    ["job of another company", (r) => (r.job.companyId = "c2"), "job_not_in_company"],
    ["unreviewed company", (r) => (r.company.status = "unreviewed"), "company_unreviewed"],
    ["rejected company", (r) => (r.company.status = "rejected"), "company_rejected"],
    ["suspended company", (r) => (r.company.status = "suspended"), "company_suspended"],
    ["unverified domain", (r) => (r.company.domainVerified = false), "domain_unverified"],
    ["draft job", (r) => (r.job.status = "draft"), "job_not_open"],
    ["closed job", (r) => (r.job.status = "closed"), "job_not_open"],
    ["deleted candidate", (r) => (r.candidate.deleted = true), "candidate_deleted"],
    ["invisible candidate", (r) => (r.candidate.visible = false), "candidate_not_visible"],
    ["candidate blocked the company", (r) => (r.candidate.blockedCompanyIds = ["c1"]), "candidate_blocked_company"],
    ["invalid now", (r) => (r.now = new Date("nope")), "invalid_now"],
    ["eligibility for another candidate", (r) => (r.eligibility = elig("display", { candidateId: "k2" })), "compliance_decision_mismatch"],
    ["eligibility for another job", (r) => (r.eligibility = elig("display", { jobId: "j2" })), "compliance_decision_mismatch"],
    ["eligibility for the wrong activity", (r) => (r.eligibility = elig("reveal")), "compliance_decision_wrong_activity"],
    ["eligibility denied", (r) => (r.eligibility = elig("display", { allowed: false })), "compliance_ineligible"],
    ["eligibility expired at now", (r) => (r.eligibility = elig("display", { nextExpiry: now })), "compliance_expired"],
    ["eligibility expired before now", (r) => (r.eligibility = elig("display", { nextExpiry: new Date("2026-11-04T00:00:00Z") })), "compliance_expired"],
  ];
  for (const [name, mutate, reason] of cases) {
    it(`denies: ${name}`, () => {
      const r = masked();
      mutate(r);
      expect(reasonOf(decideEmployerRead(r))).toBe(reason);
    });
  }
  it("an administrator may review (only viewers are refused)", () => {
    const r = masked();
    r.actor.role = "admin";
    expect(decideEmployerRead(r)).toEqual({ allow: true });
  });
  it("allows eligibility that has not yet expired", () => {
    const r = { ...masked(), eligibility: elig("display", { nextExpiry: new Date("2026-11-05T00:00:01Z") }) };
    expect(decideEmployerRead(r)).toEqual({ allow: true });
  });
});

describe("decideEmployerRead: identity-restricted resources", () => {
  const reveal = (resource: "identity" | "source_urls" | "raw_artifact"): EmployerReadRequest => ({
    ...ctx(),
    eligibility: elig("reveal"),
    resource,
  });

  for (const resource of ["identity", "source_urls"] as const) {
    it(`${resource} needs an active, correctly scoped grant`, () => {
      const r = reveal(resource);
      expect(reasonOf(decideEmployerRead(r))).toBe("no_active_grant");
      expect(decideEmployerRead({ ...r, grant })).toEqual({ allow: true });
      for (const bad of [{ active: false }, { recruiterId: "u2" }, { jobId: "j2" }, { candidateId: "k2" }, { companyId: "c2" }]) {
        expect(reasonOf(decideEmployerRead({ ...r, grant: { ...grant, ...bad } })), JSON.stringify(bad)).toBe("no_active_grant");
      }
    });
    it(`${resource} needs a reveal-activity eligibility decision, not a display one`, () => {
      const r = { ...reveal(resource), grant, eligibility: elig("display") };
      expect(reasonOf(decideEmployerRead(r))).toBe("compliance_decision_wrong_activity");
    });
  }

  it("a valid grant stops working once the member is removed, the company is suspended, or the candidate blocks", () => {
    const r: EmployerReadRequest = { ...reveal("identity"), grant };
    expect(decideEmployerRead(r)).toEqual({ allow: true });
    expect(reasonOf(decideEmployerRead({ ...r, actor: { ...r.actor, active: false } }))).toBe("actor_inactive");
    expect(reasonOf(decideEmployerRead({ ...r, company: { ...r.company, status: "suspended" } }))).toBe("company_suspended");
    expect(reasonOf(decideEmployerRead({ ...r, candidate: { ...r.candidate, blockedCompanyIds: ["c1"] } }))).toBe("candidate_blocked_company");
  });

  describe("raw artifacts need the grant AND an approval bound to that exact artifact version and scope", () => {
    const base = (): EmployerReadRequest => ({
      ...reveal("raw_artifact"),
      grant,
      artifact: { id: "a1", version: 2 },
      artifactApproval: { artifactId: "a1", version: 2, candidateId: "k1", companyId: "c1", jobId: "j1", active: true },
    });
    it("allows an exactly matching approval", () => {
      expect(decideEmployerRead(base())).toEqual({ allow: true });
    });
    it("denies a missing artifact, missing approval, inactive approval", () => {
      expect(reasonOf(decideEmployerRead({ ...base(), artifact: undefined }))).toBe("artifact_not_approved");
      expect(reasonOf(decideEmployerRead({ ...base(), artifactApproval: undefined }))).toBe("artifact_not_approved");
      const b = base();
      expect(reasonOf(decideEmployerRead({ ...b, artifactApproval: { ...b.artifactApproval!, active: false } }))).toBe("artifact_not_approved");
    });
    it("denies an approval for a different artifact, version, candidate, company or job", () => {
      const b = base();
      for (const bad of [{ artifactId: "a2" }, { version: 1 }, { candidateId: "k2" }, { companyId: "c2" }, { jobId: "j2" }]) {
        expect(reasonOf(decideEmployerRead({ ...b, artifactApproval: { ...b.artifactApproval!, ...bad } })), JSON.stringify(bad)).toBe(
          "artifact_not_approved",
        );
      }
    });
    it("rejects unsafe, fractional, zero, negative and infinite artifact versions (no float collisions)", () => {
      const b = base();
      for (const bad of [0, -1, 1.5, Infinity, NaN, 2 ** 53]) {
        expect(reasonOf(decideEmployerRead({ ...b, artifact: { id: "a1", version: bad } })), String(bad)).toBe("invalid_artifact_version");
        expect(reasonOf(decideEmployerRead({ ...b, artifactApproval: { ...b.artifactApproval!, version: bad } })), String(bad)).toBe(
          "invalid_artifact_version",
        );
      }
      // 2**53 and 2**53 + 1 are the SAME double; an approval for one must not unlock the other
      const huge = { ...b, artifact: { id: "a1", version: 2 ** 53 + 1 }, artifactApproval: { ...b.artifactApproval!, version: 2 ** 53 } };
      expect(reasonOf(decideEmployerRead(huge))).toBe("invalid_artifact_version");
    });
    it("still needs the grant", () => {
      expect(reasonOf(decideEmployerRead({ ...base(), grant: undefined }))).toBe("no_active_grant");
    });
  });
});

describe("decideCandidateSelfAccess", () => {
  const cand = { userId: "ku", deleted: false };
  it("allows the owner regardless of visibility, jobs or compliance state", () => {
    expect(decideCandidateSelfAccess({ userId: "ku" }, cand)).toEqual({ allow: true });
  });
  it("denies other users and deleted candidates", () => {
    expect(decideCandidateSelfAccess({ userId: "other" }, cand)).toEqual({ allow: false, reason: "not_owner" });
    expect(decideCandidateSelfAccess({ userId: "ku" }, { ...cand, deleted: true })).toEqual({ allow: false, reason: "candidate_deleted" });
  });
});

describe("decideReveal", () => {
  const req = (over: Partial<RevealRequest> = {}): RevealRequest => ({
    ...ctx(),
    eligibility: elig("reveal"),
    quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 0, limit: 10 } },
    ...over,
  });
  it("allows with headroom in BOTH caps and consumes quota", () => {
    expect(decideReveal(req())).toEqual({ allow: true, consumesQuota: true });
  });
  it("denies when the recruiter cap is exhausted even if the company cap has room", () => {
    expect(decideReveal(req({ quotas: { recruiter: { used: 3, limit: 3 }, company: { used: 0, limit: 10 } } }))).toEqual({
      allow: false,
      reason: "recruiter_quota_exhausted",
    });
  });
  it("denies when the company cap is exhausted even if the recruiter cap has room", () => {
    expect(decideReveal(req({ quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 10, limit: 10 } } }))).toEqual({
      allow: false,
      reason: "company_quota_exhausted",
    });
  });
  it("denies invalid quota state: NaN, negative, fractional, infinite, unsafe", () => {
    for (const bad of [NaN, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(decideReveal(req({ quotas: { recruiter: { used: bad, limit: 3 }, company: { used: 0, limit: 10 } } }))).toEqual({
        allow: false,
        reason: "invalid_quota_state",
      });
      expect(decideReveal(req({ quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 0, limit: bad } } }))).toEqual({
        allow: false,
        reason: "invalid_quota_state",
      });
    }
  });
  it("a retry with an existing matching grant is allowed and consumes no quota, even when quotas are exhausted", () => {
    const exhausted = { recruiter: { used: 3, limit: 3 }, company: { used: 10, limit: 10 } };
    expect(decideReveal(req({ quotas: exhausted, existingGrant: grant }))).toEqual({ allow: true, consumesQuota: false });
  });
  it("an existing grant for a different scope does not bypass quota", () => {
    const exhausted = { recruiter: { used: 3, limit: 3 }, company: { used: 0, limit: 10 } };
    expect(decideReveal(req({ quotas: exhausted, existingGrant: { ...grant, jobId: "j2" } }))).toEqual({
      allow: false,
      reason: "recruiter_quota_exhausted",
    });
  });
  it("an existing grant never bypasses the common checks", () => {
    const r = req({ existingGrant: grant, company: { id: "c1", status: "suspended", domainVerified: true } });
    expect(decideReveal(r)).toEqual({ allow: false, reason: "company_suspended" });
  });
  it("an administrator may reveal", () => {
    const r = req();
    r.actor.role = "admin";
    expect(decideReveal(r)).toEqual({ allow: true, consumesQuota: true });
  });
  it("an unreviewed company can never reveal, even with quota; a display-activity decision is refused", () => {
    expect(decideReveal(req({ company: { id: "c1", status: "unreviewed", domainVerified: true } }))).toEqual({ allow: false, reason: "company_unreviewed" });
    expect(decideReveal(req({ eligibility: elig("display") }))).toEqual({ allow: false, reason: "compliance_decision_wrong_activity" });
  });
});

describe("integration with the real eligibility gate", () => {
  const pointTX = { country: "US", state: "TX", localities: { status: "resolved" as const, ids: [] as string[] } };
  const where = { resolution: "resolved" as const, points: [pointTX] };
  const gateInput = (activity: Activity, over: Partial<EligibilityInput> = {}): EligibilityInput => ({
    candidateId: "k1",
    jobId: "j1",
    activity,
    candidate: where,
    job: where,
    employerNexus: where,
    applicability: { version: "a1", reviewedStates: { TX: [] } },
    signedOff: { US: { version: "fed-1", prerequisites: [] }, "US-TX": { version: "tx-1", prerequisites: [] } },
    evidence: [],
    now,
    ...over,
  });

  it("a real ALLOWED decision lets masked evidence and a reveal through", () => {
    expect(decideEmployerRead({ ...ctx(), eligibility: decideEligibility(gateInput("display")), resource: "masked_evidence" })).toEqual({ allow: true });
    const reveal = decideReveal({
      ...ctx(),
      eligibility: decideEligibility(gateInput("reveal")),
      quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 0, limit: 10 } },
    });
    expect(reveal).toEqual({ allow: true, consumesQuota: true });
  });

  it("a real DENIED decision (any reason) blocks masked evidence, identity and reveal", () => {
    const deniedInputs: Partial<EligibilityInput>[] = [
      { job: { resolution: "unresolved" } },
      { signedOff: { US: { version: "fed-1", prerequisites: [] } } },
      { applicability: { version: "a1", reviewedStates: {} } },
    ];
    for (const over of deniedInputs) {
      const display = decideEligibility(gateInput("display", over));
      const revealDecision = decideEligibility(gateInput("reveal", over));
      expect(display.allowed).toBe(false);
      expect(decideEmployerRead({ ...ctx(), eligibility: display, resource: "masked_evidence" })).toEqual({ allow: false, reason: "compliance_ineligible" });
      expect(decideEmployerRead({ ...ctx(), eligibility: revealDecision, resource: "identity", grant })).toEqual({ allow: false, reason: "compliance_ineligible" });
      expect(
        decideReveal({ ...ctx(), eligibility: revealDecision, quotas: { recruiter: { used: 0, limit: 3 }, company: { used: 0, limit: 10 } } }),
      ).toEqual({ allow: false, reason: "compliance_ineligible" });
    }
  });
});
```

- [ ] **Step 2: Run the test(s) to verify they fail**

Run: `npm test --workspace @truthboard/core -- authz.test.ts`
Expected: FAIL, the test files cannot resolve their `../src/...` modules.

- [ ] **Step 3: Write the implementation**

Create `packages/core/src/authz.ts`:

```ts
import type { Activity, EligibilityDecision } from "./eligibility";
import { isVersion } from "./versions";

export type CompanyStatus = "unreviewed" | "approved" | "rejected" | "suspended";
export type JobStatus = "draft" | "open" | "closed";
export type Role = "admin" | "recruiter" | "viewer";
export type Resource = "masked_evidence" | "identity" | "source_urls" | "raw_artifact";

export interface Actor {
  userId: string;
  companyId: string;
  role: Role;
  /** False once the member is removed from the company. */
  active: boolean;
}

export interface CompanyCtx {
  id: string;
  status: CompanyStatus;
  domainVerified: boolean;
}

export interface JobCtx {
  id: string;
  companyId: string;
  status: JobStatus;
}

export interface CandidateCtx {
  id: string;
  userId: string;
  visible: boolean;
  deleted: boolean;
  blockedCompanyIds: string[];
}

export interface Grant {
  active: boolean;
  recruiterId: string;
  companyId: string;
  jobId: string;
  candidateId: string;
}

/** The raw artifact (and exact version) being requested. */
export interface ArtifactRef {
  id: string;
  version: number;
}

/** Candidate's stored approval for ONE exact artifact version and disclosure scope (spec 6.6). */
export interface ArtifactApproval {
  artifactId: string;
  version: number;
  candidateId: string;
  companyId: string;
  jobId: string;
  active: boolean;
}

export type Deny = { allow: false; reason: string };
export type Decision = { allow: true } | Deny;

const deny = (reason: string): Deny => ({ allow: false, reason });

interface Common {
  actor: Actor;
  company: CompanyCtx;
  job: JobCtx;
  candidate: CandidateCtx;
  /** Must be bound to this candidate, job and activity, and unexpired at `now`. */
  eligibility: EligibilityDecision;
  now: Date;
}

export interface EmployerReadRequest extends Common {
  resource: Resource;
  grant?: Grant;
  artifact?: ArtifactRef;
  artifactApproval?: ArtifactApproval;
}

function commonChecks(req: Common, activity: Activity): Deny | null {
  const { actor, company, job, candidate, eligibility } = req;
  if (!(req.now instanceof Date) || Number.isNaN(req.now.getTime())) return deny("invalid_now");
  if (!actor.active) return deny("actor_inactive");
  if (actor.role === "viewer") return deny("role_not_permitted");
  if (actor.companyId !== company.id) return deny("actor_not_in_company");
  if (job.companyId !== company.id) return deny("job_not_in_company");
  if (company.status !== "approved") return deny(`company_${company.status}`);
  if (!company.domainVerified) return deny("domain_unverified");
  if (job.status !== "open") return deny("job_not_open");
  if (candidate.deleted) return deny("candidate_deleted");
  if (!candidate.visible) return deny("candidate_not_visible");
  if (candidate.blockedCompanyIds.includes(company.id)) return deny("candidate_blocked_company");
  if (eligibility.candidateId !== candidate.id || eligibility.jobId !== job.id) {
    return deny("compliance_decision_mismatch");
  }
  if (eligibility.activity !== activity) return deny("compliance_decision_wrong_activity");
  if (!eligibility.allowed) return deny("compliance_ineligible");
  if (eligibility.nextExpiry !== null && !(req.now < eligibility.nextExpiry)) return deny("compliance_expired");
  return null;
}

/** Employer-side read rules (spec 6.5, 6.6). Every condition must hold. */
export function decideEmployerRead(req: EmployerReadRequest): Decision {
  const activity: Activity = req.resource === "masked_evidence" ? "display" : "reveal";
  const failed = commonChecks(req, activity);
  if (failed) return failed;
  if (req.resource === "masked_evidence") return { allow: true };

  if (!grantMatches(req.grant, req)) return deny("no_active_grant");

  if (req.resource === "raw_artifact") {
    const a = req.artifact;
    const ap = req.artifactApproval;
    if ((a !== undefined && !isVersion(a.version)) || (ap !== undefined && !isVersion(ap.version))) {
      return deny("invalid_artifact_version");
    }
    const ok =
      a !== undefined &&
      ap !== undefined &&
      ap.active &&
      ap.artifactId === a.id &&
      ap.version === a.version &&
      ap.candidateId === req.candidate.id &&
      ap.companyId === req.company.id &&
      ap.jobId === req.job.id;
    if (!ok) return deny("artifact_not_approved");
  }
  return { allow: true };
}

function grantMatches(g: Grant | undefined, req: Common): boolean {
  return (
    g !== undefined &&
    g.active &&
    g.recruiterId === req.actor.userId &&
    g.companyId === req.company.id &&
    g.jobId === req.job.id &&
    g.candidateId === req.candidate.id
  );
}

/**
 * Candidate self-access (view, correct, accommodation, export, consent, block, delete).
 * Deliberately NOT gated by visibility, jobs, eligibility or hiring suspensions (spec 6.6).
 */
export function decideCandidateSelfAccess(
  actor: { userId: string },
  candidate: Pick<CandidateCtx, "userId" | "deleted">,
): Decision {
  if (actor.userId !== candidate.userId) return deny("not_owner");
  if (candidate.deleted) return deny("candidate_deleted");
  return { allow: true };
}

export interface QuotaCounter {
  used: number;
  limit: number;
}

export interface RevealRequest extends Common {
  /** Independent caps (spec 6.5); both must have headroom. */
  quotas: { recruiter: QuotaCounter; company: QuotaCounter };
  /** An already-active grant for this exact scope makes a retry idempotent. */
  existingGrant?: Grant;
}

export type RevealDecision =
  | { allow: true; consumesQuota: boolean }
  | { allow: false; reason: string };

const validCount = (n: number) => Number.isSafeInteger(n) && n >= 0;

/**
 * Reveal needs the reveal-activity eligibility decision and headroom in BOTH the recruiter and
 * company caps. A retry with an existing matching grant is allowed and consumes no quota.
 */
export function decideReveal(req: RevealRequest): RevealDecision {
  const failed = commonChecks(req, "reveal");
  if (failed) return failed;
  if (grantMatches(req.existingGrant, req)) return { allow: true, consumesQuota: false };
  for (const [name, q] of [["recruiter", req.quotas.recruiter], ["company", req.quotas.company]] as const) {
    if (!validCount(q.used) || !validCount(q.limit)) return deny("invalid_quota_state");
    if (q.used >= q.limit) return deny(`${name}_quota_exhausted`);
  }
  return { allow: true, consumesQuota: true };
}
```

- [ ] **Step 4: Run the test(s) and the typecheck to verify they pass**

Run: `npm test --workspace @truthboard/core -- authz.test.ts && npm run typecheck --workspace @truthboard/core`
Expected: every test PASSES; typecheck prints nothing and exits 0.

- [ ] **Step 5: Quick mutation check**

Copy the file (`cp packages/core/src/authz.ts /tmp/authz.ts.bak`), delete ONE guard clause the tests are meant to protect, run the test file(s), confirm at least one test FAILS, then copy the backup back and rerun to confirm green. (Task 10 runs the full systematic sweep; this catches an obviously toothless test early.)

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/authz.ts packages/core/test/authz.test.ts
git commit -m "feat(core): operation-specific authorization for employer reads, reveal and candidate self-access"
```

- [ ] **Step: Codex review (loop until clean)**

Run: `scripts/codex-review.sh "identity harvesting (unreviewed or suspended companies, removed members, blocked companies, wrong-scope grants), eligibility bound to candidate/job/activity and expiry, raw artifacts needing an approval for the exact (safe-integer) version and scope, independent recruiter and company quotas with idempotent retries, candidate rights never blocked by hiring suspension" "$(cat .git/task-base-t7)"`
Expected: exit code 0 and first line `CLEAN`. Exit 1 means findings: fix every one (or write down in the commit message why a finding is wrong), commit, and rerun the SAME command. It reviews the cumulative diff since the task began, so each rerun covers the original work plus all fixes. Exit 2 means the review itself failed (read the diagnostics path it prints); fix the cause and rerun. A task is not done until this exits 0.

### Task 8: Egress safety: CIDR-based IP classification, DNS pinning, URL allowlists

**Spec:** 4a (allowlisted hosts, canonical URLs incl. Vimeo privacy hashes), 11.3 (single egress rules, DNS pinning)

**Files:**
- Create: `packages/core/src/egress.ts`
- Create: `packages/core/test/egress.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `isPublicIp`, `pickPinnedAddress(resolved)`, `validateVideoUrl`, `validateRedirect`, `validateGenericHttpsUrl`, `BLOCKED_IPV4_CIDRS`, `BLOCKED_IPV6_CIDRS`. The future egress service resolves DNS, calls `pickPinnedAddress`, and connects only to the returned address.

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t8`

- [ ] **Step 1: Write the failing test(s)**

Create `packages/core/test/egress.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  isPublicIp,
  pickPinnedAddress,
  validateGenericHttpsUrl,
  validateRedirect,
  validateVideoUrl,
} from "../src/egress";

// Independent reference list and arithmetic, so the tests never trust the code under test.
// (IANA IPv4 special-purpose registry, plus deployment-specific platform addresses.)
const EXPECTED_BLOCKED_IPV4 = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
  "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15",
  "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4", "168.63.129.16/32",
];
const toInt = (ip: string) => ip.split(".").reduce((a, o) => a * 256 + Number(o), 0);
const toIp = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");
const range = (cidr: string): [number, number] => {
  const [base, bits] = cidr.split("/");
  const size = 2 ** (32 - Number(bits));
  const start = Math.floor(toInt(base!) / size) * size;
  return [start, start + size - 1];
};
const blockedByAny = (n: number) =>
  EXPECTED_BLOCKED_IPV4.some((c) => {
    const [lo, hi] = range(c);
    return n >= lo && n <= hi;
  });

describe("isPublicIp: IPv4 ranges, each tested at both edges and just outside", () => {
  for (const cidr of EXPECTED_BLOCKED_IPV4) {
    const [lo, hi] = range(cidr);
    it(`blocks ${cidr} (first and last address)`, () => {
      expect(isPublicIp(toIp(lo)), toIp(lo)).toBe(false);
      expect(isPublicIp(toIp(hi)), toIp(hi)).toBe(false);
    });
    it(`treats the neighbours of ${cidr} by whether another blocked range covers them`, () => {
      for (const n of [lo - 1, hi + 1]) {
        if (n < 0 || n > 2 ** 32 - 1) continue;
        expect(isPublicIp(toIp(n)), toIp(n)).toBe(!blockedByAny(n));
      }
    });
  }
  it("accepts ordinary public addresses", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.255.255", "172.32.0.1", "100.63.255.255", "100.128.0.1", "11.0.0.1"]) {
      expect(isPublicIp(ip), ip).toBe(true);
    }
  });
  it("blocks the cloud metadata and Azure platform addresses explicitly", () => {
    expect(isPublicIp("169.254.169.254")).toBe(false);
    expect(isPublicIp("168.63.129.16")).toBe(false);
    expect(isPublicIp("168.63.129.15")).toBe(true);
    expect(isPublicIp("168.63.129.17")).toBe(true);
  });
});

describe("isPublicIp: IPv6", () => {
  it("accepts ordinary global unicast addresses", () => {
    for (const ip of ["2606:4700:4700::1111", "2001:4860:4860::8888", "2001:200::1", "2003::1", "3fff:1000::1", "2000::1"]) {
      expect(isPublicIp(ip), ip).toBe(true);
    }
  });
  it("blocks special-purpose ranges inside global unicast, at both edges", () => {
    const bad = [
      "2001::", "2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff", "2001:2::1", // 2001::/23 incl. benchmarking
      "2001:db8::", "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff", // documentation
      "2002::", "2002:ffff:ffff:ffff:ffff:ffff:ffff:ffff", // 6to4
      "3fff::", "3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff", "3fff::1", // 3fff::/20 documentation
    ];
    for (const ip of bad) expect(isPublicIp(ip), ip).toBe(false);
  });
  it("blocks everything outside global unicast", () => {
    const bad = [
      "::", "::1", "::1.2.3.4", "::2", "64:ff9b::808:808", "64:ff9b:1::1", "100::1", "5f00::1",
      "fc00::", "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", "fe80::1", "febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      "fec0::1", "ff00::", "ff02::1", "1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", "4000::1",
    ];
    for (const ip of bad) expect(isPublicIp(ip), ip).toBe(false);
  });
  it("parses uppercase hexadecimal: public stays public, blocked stays blocked", () => {
    expect(isPublicIp("2A00:1450:4001:81B::200E")).toBe(true);
    for (const ip of ["FE80::1", "FC00::1", "2001:DB8::1", "::FFFF:A00:1"]) expect(isPublicIp(ip), ip).toBe(false);
  });
  it("classifies v4-mapped addresses by the embedded IPv4 address", () => {
    for (const ip of ["::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:7f00:1", "::ffff:a00:1", "::ffff:169.254.169.254", "::ffff:168.63.129.16"]) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
    expect(isPublicIp("::ffff:8.8.8.8")).toBe(true);
    expect(isPublicIp("::ffff:808:808")).toBe(true);
  });
  it("rejects garbage, octal-looking and non-IP strings", () => {
    for (const ip of ["", "localhost", "999.1.1.1", "010.0.0.1", "1.2.3", "8.8.8.8/32", "fe80::1%eth0", "example.com", "2001:db8:::1"]) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
  });
});

describe("pickPinnedAddress", () => {
  it("pins the first address when every resolved address is public", () => {
    expect(pickPinnedAddress(["8.8.8.8", "1.1.1.1"])).toEqual({ ok: true, address: "8.8.8.8" });
  });
  it("rejects when ANY resolved address is non-public (rebinding defence)", () => {
    expect(pickPinnedAddress(["8.8.8.8", "169.254.169.254"])).toEqual({ ok: false, reason: "non_public_address:169.254.169.254" });
  });
  it("rejects the classifier bypasses found in review: benchmarking, documentation, Azure", () => {
    for (const ip of ["2001:2::1", "3fff::1", "168.63.129.16"]) {
      expect(pickPinnedAddress([ip]), ip).toEqual({ ok: false, reason: `non_public_address:${ip}` });
    }
  });
  it("rejects an empty resolution", () => {
    expect(pickPinnedAddress([])).toEqual({ ok: false, reason: "no_addresses" });
  });
});

describe("validateVideoUrl", () => {
  const yt = "dQw4w9WgXcQ";
  it("canonicalizes YouTube forms", () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${yt}&t=10`,
      `https://youtube.com/watch?v=${yt}`,
      `https://m.youtube.com/watch?v=${yt}`,
      `https://youtu.be/${yt}?si=abc`,
      `https://www.youtube.com/shorts/${yt}`,
      `https://www.youtube.com/embed/${yt}`,
      `https://www.youtube.com/live/${yt}`,
      `https://www.youtube.com./watch?v=${yt}`,
    ]) {
      expect(validateVideoUrl(url), url).toEqual({
        ok: true,
        provider: "youtube",
        videoId: yt,
        canonicalUrl: `https://www.youtube.com/watch?v=${yt}`,
      });
    }
  });
  it("canonicalizes Vimeo forms and preserves the privacy hash for unlisted videos", () => {
    const plain = { ok: true, provider: "vimeo", videoId: "123456", canonicalUrl: "https://vimeo.com/123456" };
    expect(validateVideoUrl("https://vimeo.com/123456")).toMatchObject(plain);
    expect(validateVideoUrl("https://player.vimeo.com/video/123456")).toMatchObject(plain);
    const hashed = { ok: true, canonicalUrl: "https://vimeo.com/123456/abcdef0123" };
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123")).toMatchObject(hashed);
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123")).toMatchObject(hashed);
    expect(validateVideoUrl("https://player.vimeo.com/video/123456?h=abcdef0123&autoplay=1")).toMatchObject(hashed);
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123?h=abcdef0123")).toMatchObject(hashed);
  });
  it("rejects conflicting or malformed Vimeo hashes", () => {
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123?h=ffffff9999")).toEqual({ ok: false, reason: "conflicting_vimeo_hash" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=ab")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=ab!cdef0123")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("rejects other hosts, lookalikes and subdomain tricks", () => {
    for (const url of [
      "https://evil.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
      "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.evil/watch?v=dQw4w9WgXcQ",
      "https://loom.com/share/abc",
    ]) {
      expect(validateVideoUrl(url), url).toEqual({ ok: false, reason: "host_not_allowlisted" });
    }
  });
  it("rejects non-https, credentials, ports, and malformed ids", () => {
    expect(validateVideoUrl("http://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "not_https" });
    expect(validateVideoUrl("https://user:pw@www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "credentials_in_url" });
    expect(validateVideoUrl("https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "non_default_port" });
    expect(validateVideoUrl("https://www.youtube.com/watch?v=short")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://vimeo.com/abc")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("not a url")).toEqual({ ok: false, reason: "invalid_url" });
    expect(validateVideoUrl("javascript:alert(1)")).toEqual({ ok: false, reason: "not_https" });
  });
  it("rejects an eleven-character YouTube id containing forbidden characters", () => {
    for (const bad of ["abcdefghij%26", "abcdefghi%2Fk", "abcdefghi%20k", "abcdefghi.k", "abcdefghi%3Dk", "abcdefghi%3Fk", "abcdefghi%25k"]) {
      expect(validateVideoUrl(`https://www.youtube.com/watch?v=${bad}`), bad).toEqual({ ok: false, reason: "invalid_video_id" });
    }
    expect(validateVideoUrl("https://youtu.be/abcdefghi.k")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("rejects a Vimeo id that merely starts with digits", () => {
    for (const bad of ["123abc", "123-456", "1a", "12.5"]) {
      expect(validateVideoUrl(`https://vimeo.com/${bad}`), bad).toEqual({ ok: false, reason: "invalid_video_id" });
    }
    expect(validateVideoUrl("https://player.vimeo.com/video/123abc")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("accepts www.vimeo.com and YouTube ids that contain underscores and hyphens", () => {
    expect(validateVideoUrl("https://www.vimeo.com/123456")).toMatchObject({ ok: true, canonicalUrl: "https://vimeo.com/123456" });
    for (const id of ["a_b-c_d-e_f", "-----------", "___________"]) {
      expect(validateVideoUrl(`https://youtu.be/${id}`), id).toMatchObject({ ok: true, videoId: id });
    }
  });
  it("rejects a Vimeo player URL whose path is not /video/<id>", () => {
    expect(validateVideoUrl("https://player.vimeo.com/not-video/123456")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://player.vimeo.com/123456")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("rejects password-only credentials", () => {
    expect(validateVideoUrl("https://:pw@www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "credentials_in_url" });
    expect(validateVideoUrl("https://user@www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "credentials_in_url" });
  });
  it("rejects a malformed Vimeo privacy hash in the PATH on its own", () => {
    for (const url of ["https://vimeo.com/123456/ab", "https://vimeo.com/123456/ab!cdef0123", "https://vimeo.com/123456/" + "a".repeat(40)]) {
      expect(validateVideoUrl(url), url).toEqual({ ok: false, reason: "invalid_video_id" });
    }
  });
  it("validates redirect targets against the same allowlist", () => {
    expect(validateRedirect("https://internal.corp/x")).toEqual({ ok: false, reason: "host_not_allowlisted" });
    expect(validateRedirect("https://youtu.be/dQw4w9WgXcQ")).toMatchObject({ ok: true });
  });
});

describe("validateGenericHttpsUrl", () => {
  it("accepts an ordinary https URL and normalizes a trailing dot", () => {
    expect(validateGenericHttpsUrl("https://example.com/about")).toEqual({ ok: true, host: "example.com", url: "https://example.com/about" });
    expect(validateGenericHttpsUrl("https://example.com./about")).toMatchObject({ ok: true, host: "example.com" });
  });
  it("rejects IP literals, internal names (with or without trailing dot), http, credentials and ports", () => {
    expect(validateGenericHttpsUrl("https://127.0.0.1/")).toEqual({ ok: false, reason: "ip_literal_host" });
    expect(validateGenericHttpsUrl("https://[::1]/")).toEqual({ ok: false, reason: "ip_literal_host" });
    expect(validateGenericHttpsUrl("https://localhost/")).toEqual({ ok: false, reason: "single_label_host" });
    expect(validateGenericHttpsUrl("https://app.localhost/")).toEqual({ ok: false, reason: "internal_host" });
    expect(validateGenericHttpsUrl("https://db.internal/")).toEqual({ ok: false, reason: "internal_host" });
    expect(validateGenericHttpsUrl("https://db.internal./")).toEqual({ ok: false, reason: "internal_host" });
    for (const host of ["printer.local", "x.localdomain", "router.home", "nas.lan", "a.b.local"]) {
      expect(validateGenericHttpsUrl(`https://${host}/`), host).toEqual({ ok: false, reason: "internal_host" });
    }
    expect(validateGenericHttpsUrl("https://:pw@example.com/")).toEqual({ ok: false, reason: "credentials_in_url" });
    expect(validateGenericHttpsUrl("https://user@example.com/")).toEqual({ ok: false, reason: "credentials_in_url" });
    // lookalikes that merely END in these words are ordinary hosts
    expect(validateGenericHttpsUrl("https://notlocal.com/")).toMatchObject({ ok: true });
    expect(validateGenericHttpsUrl("https://homelan.example.com/")).toMatchObject({ ok: true });
    expect(validateGenericHttpsUrl("http://example.com/")).toEqual({ ok: false, reason: "not_https" });
    expect(validateGenericHttpsUrl("https://a:b@example.com/")).toEqual({ ok: false, reason: "credentials_in_url" });
    expect(validateGenericHttpsUrl("https://example.com:444/")).toEqual({ ok: false, reason: "non_default_port" });
  });
});

describe("duplicate query parameters cannot hide a conflict", () => {
  it("rejects two different Vimeo hashes in the query, and a malformed second one", () => {
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123&h=ffffff9999")).toEqual({ ok: false, reason: "conflicting_vimeo_hash" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123&h=zz")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=zz&h=abcdef0123")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123?h=abcdef0123&h=ffffff9999")).toEqual({ ok: false, reason: "conflicting_vimeo_hash" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123&h=")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("still accepts repeated identical hashes and a matching path hash", () => {
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123&h=abcdef0123")).toMatchObject({ ok: true, canonicalUrl: "https://vimeo.com/123456/abcdef0123" });
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123?h=abcdef0123&h=abcdef0123")).toMatchObject({ ok: true, canonicalUrl: "https://vimeo.com/123456/abcdef0123" });
  });
  it("rejects more than one YouTube v parameter, even when they agree", () => {
    expect(validateVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&v=aaaaaaaaaaa")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toMatchObject({ ok: true, videoId: "dQw4w9WgXcQ" });
  });
});

// Independent IPv6 reference (IANA IPv6 special-purpose address registry, entries inside global unicast), with its own arithmetic.
const REF_V6_SPECIAL = ["2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"];
const v6ToBig = (ip: string): bigint => {
  const [head, tail] = ip.split("::");
  const groups = (part: string | undefined) => (part ? part.split(":") : []);
  const h = groups(head);
  const t2 = ip.includes("::") ? groups(tail) : [];
  const all = ip.includes("::") ? [...h, ...Array(8 - h.length - t2.length).fill("0"), ...t2] : h;
  return all.reduce((acc, g) => (acc << 16n) | BigInt(parseInt(g, 16)), 0n);
};
const bigToV6 = (n: bigint): string => Array.from({ length: 8 }, (_, i) => ((n >> BigInt(16 * (7 - i))) & 0xffffn).toString(16)).join(":");
const v6Range = (cidr: string): [bigint, bigint] => {
  const [base, bits] = cidr.split("/");
  const size = 1n << BigInt(128 - Number(bits));
  const lo = (v6ToBig(base!) / size) * size;
  return [lo, lo + size - 1n];
};
const GLOBAL_UNICAST = v6Range("2000::/3");
const expectedPublicV6 = (n: bigint) =>
  n >= GLOBAL_UNICAST[0] && n <= GLOBAL_UNICAST[1] && !REF_V6_SPECIAL.some((c) => {
    const [lo, hi] = v6Range(c);
    return n >= lo && n <= hi;
  });

describe("isPublicIp: IPv6 boundaries against an independent reference, including the neighbours", () => {
  it("the helper arithmetic itself is right", () => {
    expect(bigToV6(v6ToBig("2001:db8::1"))).toBe("2001:db8:0:0:0:0:0:1");
    expect(v6Range("2001:db8::/32")).toEqual([v6ToBig("2001:db8::"), v6ToBig("2001:db8:ffff:ffff:ffff:ffff:ffff:ffff")]);
    expect(v6Range("2000::/3")[1]).toBe(v6ToBig("3fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"));
  });
  for (const cidr of [...REF_V6_SPECIAL, "2000::/3"]) {
    const [lo, hi] = v6Range(cidr);
    it(`classifies both edges and both neighbours of ${cidr} exactly as the reference does`, () => {
      for (const n of [lo - 1n, lo, lo + 1n, hi - 1n, hi, hi + 1n]) {
        if (n < 0n || n >= 1n << 128n) continue;
        expect(isPublicIp(bigToV6(n)), bigToV6(n)).toBe(expectedPublicV6(n));
      }
    });
  }
  it("a /31 or /33 mistake in any special range would change a neighbour's answer", () => {
    // 2001:db9:: is just outside 2001:db8::/32 and must stay public; 2001:200:: is just outside 2001::/23.
    expect(isPublicIp("2001:db9::")).toBe(true);
    expect(isPublicIp("2001:db7:ffff:ffff:ffff:ffff:ffff:ffff")).toBe(true);
    expect(isPublicIp("2001:200::")).toBe(true);
    expect(isPublicIp("2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff")).toBe(false);
    expect(isPublicIp("2003::")).toBe(true);
    expect(isPublicIp("2001:ffff:ffff:ffff:ffff:ffff:ffff:ffff")).toBe(true);
    expect(isPublicIp("3fff:1000::")).toBe(true);
    expect(isPublicIp("3ffe:ffff:ffff:ffff:ffff:ffff:ffff:ffff")).toBe(true);
  });
});

describe("isPublicIp: every IPv4 boundary through v4-mapped IPv6, dotted and hexadecimal", () => {
  const mapped = (n: number) => ({
    dotted: `::ffff:${toIp(n)}`,
    hex: `::ffff:${(Math.floor(n / 65536)).toString(16)}:${(n % 65536).toString(16)}`,
    upper: `::FFFF:${(Math.floor(n / 65536)).toString(16).toUpperCase()}:${(n % 65536).toString(16).toUpperCase()}`,
  });
  for (const cidr of EXPECTED_BLOCKED_IPV4) {
    const [lo, hi] = range(cidr);
    it(`agrees with the reference at the edges and neighbours of ${cidr}`, () => {
      for (const n of [lo - 1, lo, hi, hi + 1]) {
        if (n < 0 || n > 2 ** 32 - 1) continue;
        const want = !blockedByAny(n);
        const forms = mapped(n);
        for (const [name, ip] of Object.entries(forms)) expect(isPublicIp(ip), `${name} ${ip}`).toBe(want);
        expect(isPublicIp(toIp(n)), toIp(n)).toBe(want);
      }
    });
  }
});
```

- [ ] **Step 2: Run the test(s) to verify they fail**

Run: `npm test --workspace @truthboard/core -- egress.test.ts`
Expected: FAIL, the test files cannot resolve their `../src/...` modules.

- [ ] **Step 3: Write the implementation**

Create `packages/core/src/egress.ts`:

```ts
import { isIP } from "node:net";

/** IPv4 special-purpose and deployment-specific ranges that are never valid outbound targets. */
export const BLOCKED_IPV4_CIDRS = [
  "0.0.0.0/8", // "this network"
  "10.0.0.0/8", // private
  "100.64.0.0/10", // carrier-grade NAT (also Alibaba metadata 100.100.100.200)
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local (cloud metadata 169.254.169.254)
  "172.16.0.0/12", // private
  "192.0.0.0/24", // IETF protocol assignments
  "192.0.2.0/24", // documentation
  "192.88.99.0/24", // deprecated 6to4 relay
  "192.168.0.0/16", // private
  "198.18.0.0/15", // benchmarking
  "198.51.100.0/24", // documentation
  "203.0.113.0/24", // documentation
  "224.0.0.0/4", // multicast
  "240.0.0.0/4", // reserved (includes broadcast)
  "168.63.129.16/32", // Azure platform services (deployment-specific)
] as const;

/** IPv6 ranges blocked inside the otherwise-allowed global unicast block 2000::/3. */
export const BLOCKED_IPV6_CIDRS = [
  "2001::/23", // IETF protocol assignments (includes benchmarking 2001:2::/48)
  "2001:db8::/32", // documentation
  "2002::/16", // 6to4
  "3fff::/20", // documentation
] as const;

/** IPv6 ranges outside 2000::/3 are blocked wholesale; listed here for documentation and tests. */
export const BLOCKED_IPV6_OUTSIDE_GLOBAL = [
  "::/96", // unspecified, loopback, IPv4-compatible
  "64:ff9b::/96", // NAT64
  "64:ff9b:1::/48", // local-use NAT64
  "100::/64", // discard-only
  "5f00::/16", // SRv6 SIDs
  "fc00::/7", // unique local
  "fe80::/10", // link-local
  "fec0::/10", // deprecated site-local
  "ff00::/8", // multicast
] as const;

function parseIPv4(s: string): number | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let v = 0;
  for (const p of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    v = v * 256 + n;
  }
  return v;
}

/** Parse an IPv6 literal into a 128-bit BigInt, or null. */
function parseIPv6(input: string): bigint | null {
  if (input.includes("%")) return null;
  let s = input.toLowerCase();
  let tail: number[] = [];
  if (s.includes(".")) {
    const idx = s.lastIndexOf(":");
    const v4 = parseIPv4(s.slice(idx + 1));
    if (v4 === null) return null;
    tail = [Math.floor(v4 / 65536), v4 % 65536];
    s = s.slice(0, idx + 1) + "0:0";
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const toGroups = (h: string) => (h === "" ? [] : h.split(":"));
  const head = toGroups(halves[0]!);
  const rest = halves.length === 2 ? toGroups(halves[1]!) : [];
  const all =
    halves.length === 2 ? [...head, ...new Array(8 - head.length - rest.length).fill("0"), ...rest] : head;
  if (all.length !== 8) return null;
  const groups = all.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  if (groups.some(Number.isNaN)) return null;
  if (tail.length) {
    groups[6] = tail[0]!;
    groups[7] = tail[1]!;
  }
  return groups.reduce((acc, g) => (acc << 16n) | BigInt(g), 0n);
}

function inV4Cidr(ip: number, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const bits = Number(bitsRaw);
  const b = parseIPv4(base!)!;
  const size = 2 ** (32 - bits);
  return Math.floor(ip / size) === Math.floor(b / size);
}

function inV6Cidr(ip: bigint, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const shift = BigInt(128 - Number(bitsRaw));
  return ip >> shift === parseIPv6(base!)! >> shift;
}

const V6_MAPPED_PREFIX = 0xffffn; // ::ffff:0:0/96

/** True only for globally routable public addresses. Anything unparseable is false. */
export function isPublicIp(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) {
    const v = parseIPv4(ip);
    return v !== null && !BLOCKED_IPV4_CIDRS.some((c) => inV4Cidr(v, c));
  }
  if (kind === 6) {
    const v = parseIPv6(ip);
    if (v === null) return false;
    if (v >> 32n === V6_MAPPED_PREFIX) {
      const embedded = Number(v & 0xffffffffn);
      return !BLOCKED_IPV4_CIDRS.some((c) => inV4Cidr(embedded, c));
    }
    if (v >> 125n !== 1n) return false; // only global unicast 2000::/3 can be public
    return !BLOCKED_IPV6_CIDRS.some((c) => inV6Cidr(v, c));
  }
  return false;
}

export type PinResult = { ok: true; address: string } | { ok: false; reason: string };

/**
 * DNS-rebinding defence (spec 11.3): ALL resolved addresses must be public, and the
 * caller must connect to the returned address, never re-resolving the hostname.
 */
export function pickPinnedAddress(resolved: string[]): PinResult {
  if (resolved.length === 0) return { ok: false, reason: "no_addresses" };
  const bad = resolved.find((a) => !isPublicIp(a));
  if (bad !== undefined) return { ok: false, reason: `non_public_address:${bad}` };
  return { ok: true, address: resolved[0]! };
}

export type VideoProvider = "youtube" | "vimeo";

export type VideoUrlResult =
  | { ok: true; provider: VideoProvider; videoId: string; canonicalUrl: string }
  | { ok: false; reason: string };

const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_HASH = /^[A-Za-z0-9]{6,32}$/;

/** Parse an https URL and return it with a normalized host (single trailing dot removed). */
function parseHttps(raw: string): { url: URL; host: string } | { error: string } {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { error: "invalid_url" };
  }
  if (u.protocol !== "https:") return { error: "not_https" };
  if (u.username || u.password) return { error: "credentials_in_url" };
  if (u.port !== "") return { error: "non_default_port" };
  return { url: u, host: u.hostname.replace(/\.$/, "") };
}

/** Allowlisted video links only (spec 4a). Returns a canonical form. */
export function validateVideoUrl(raw: string): VideoUrlResult {
  const parsed = parseHttps(raw);
  if ("error" in parsed) return { ok: false, reason: parsed.error };
  const { url: u, host } = parsed;
  const segs = u.pathname.split("/").filter(Boolean);

  if (YT_HOSTS.has(host)) {
    let id: string | undefined;
    if (host === "youtu.be") id = segs[0];
    else if (segs[0] === "watch") {
      // More than one `v` is ambiguous (which video did the candidate mean?), so it is rejected rather than first-wins.
      const all = u.searchParams.getAll("v");
      if (all.length > 1) return { ok: false, reason: "invalid_video_id" };
      id = all[0];
    }
    else if (["shorts", "embed", "live"].includes(segs[0] ?? "")) id = segs[1];
    if (!id || !YT_ID.test(id)) return { ok: false, reason: "invalid_video_id" };
    return {
      ok: true,
      provider: "youtube",
      videoId: id,
      canonicalUrl: `https://www.youtube.com/watch?v=${id}`,
    };
  }

  if (VIMEO_HOSTS.has(host)) {
    const parts = host === "player.vimeo.com" ? (segs[0] === "video" ? segs.slice(1) : []) : segs;
    const id = parts[0];
    const pathHash = parts[1];
    const queryHashes = u.searchParams.getAll("h");
    if (!id || !/^\d+$/.test(id)) return { ok: false, reason: "invalid_video_id" };
    // Every hash value, in the path and in every `h` parameter, must be well formed and all must agree.
    for (const h of [pathHash, ...queryHashes]) {
      if (h !== undefined && !VIMEO_HASH.test(h)) return { ok: false, reason: "invalid_video_id" };
    }
    const hashes = [pathHash, ...queryHashes].filter((h): h is string => h !== undefined);
    if (new Set(hashes).size > 1) return { ok: false, reason: "conflicting_vimeo_hash" };
    const hash = hashes[0];
    return {
      ok: true,
      provider: "vimeo",
      videoId: id,
      canonicalUrl: hash ? `https://vimeo.com/${id}/${hash}` : `https://vimeo.com/${id}`,
    };
  }

  return { ok: false, reason: "host_not_allowlisted" };
}

/** A redirect target must itself pass the same allowlist (spec 4a, 11.3). */
export function validateRedirect(target: string): VideoUrlResult {
  return validateVideoUrl(target);
}

export type HttpsUrlResult = { ok: true; host: string; url: string } | { ok: false; reason: string };

/** Generic outbound links (company URLs, other links): https, no IP literals, no internal names. */
export function validateGenericHttpsUrl(raw: string): HttpsUrlResult {
  const parsed = parseHttps(raw);
  if ("error" in parsed) return { ok: false, reason: parsed.error };
  const { url: u, host } = parsed;
  if (host.startsWith("[") || isIP(host) !== 0) return { ok: false, reason: "ip_literal_host" };
  if (!host.includes(".")) return { ok: false, reason: "single_label_host" };
  if (/(^|\.)(localhost|local|internal|localdomain|home|lan)$/.test(host)) {
    return { ok: false, reason: "internal_host" };
  }
  return { ok: true, host, url: u.toString() };
}
```

- [ ] **Step 4: Run the test(s) and the typecheck to verify they pass**

Run: `npm test --workspace @truthboard/core -- egress.test.ts && npm run typecheck --workspace @truthboard/core`
Expected: every test PASSES; typecheck prints nothing and exits 0.

- [ ] **Step 5: Quick mutation check**

Copy the file (`cp packages/core/src/egress.ts /tmp/egress.ts.bak`), delete ONE guard clause the tests are meant to protect, run the test file(s), confirm at least one test FAILS, then copy the backup back and rerun to confirm green. (Task 10 runs the full systematic sweep; this catches an obviously toothless test early.)

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/egress.ts packages/core/test/egress.test.ts
git commit -m "feat(core): CIDR-based egress classification, address pinning and URL validation"
```

- [ ] **Step: Codex review (loop until clean)**

Run: `scripts/codex-review.sh "special-purpose range coverage at both edges against an independent reference list, IPv6 outside and inside global unicast, v4-mapped forms, DNS rebinding via mixed answers, lookalike hosts, Vimeo hash preservation and conflicts, trailing-dot hostnames" "$(cat .git/task-base-t8)"`
Expected: exit code 0 and first line `CLEAN`. Exit 1 means findings: fix every one (or write down in the commit message why a finding is wrong), commit, and rerun the SAME command. It reviews the cumulative diff since the task began, so each rerun covers the original work plus all fixes. Exit 2 means the review itself failed (read the diagnostics path it prints); fix the cause and rerun. A task is not done until this exits 0.

### Task 9: Evidence set, source groups, highlights and summary vetting

**Spec:** 1a (evidence, never people; neutral order), 4b (12-receipt cap, evidence sufficiency, source groups, highlights), 7.2 (a source is the underlying channel, repository or site), 7.6 (summary rules)

**Files:**
- Create: `packages/core/src/evidence-set.ts`
- Create: `packages/core/src/evidence-summary.ts`
- Create: `packages/core/test/evidence-set.test.ts`
- Create: `packages/core/test/evidence-summary.test.ts`

**Interfaces:**
- Consumes: `confidence` from Task 2 (a test shows twelve receipts from one source are not high confidence).
- Produces: `MAX_APPROVED_RECEIPTS`, `MIN_RECEIPTS_BOUNDS`, `checkApprovalCapacity(approvedIds, receiptId)`, `evidenceSufficiency(usable, min)`, `groupBySufficiency(items, min)` (every item lands in exactly one list, in order), `groupBySource(items)`, `neutralOrder(candidateIds, seed)` (deterministic pseudo-random list order that depends only on the ids and a per-session seed, never on a score or the supplied order; there is deliberately no score-ordering function), `selectHighlights(items)` (only three reasons exist: set a score, weakens a score, newest of a source with two or more dated receipts), `vetSummary(lines, ctx)` (drops lines that are empty, uncited, cite an unapproved receipt, contain a hidden term, recommend or judge a person, or mention a protected characteristic; reports `complete: false` and `uncoveredCounterEvidence` when no kept line in the "does not show" section still cites a required counter-evidence receipt (every `SummaryLine` carries a `section`: `shows` or `does_not_show`), in which case the caller regenerates or withholds the summary), types `HighlightInput`, `HighlightReason`, `SummaryLine`, `VetContext`, `VetResult`. Adapters call `checkApprovalCapacity` in the same transaction as `approve`, use `groupBySufficiency` only to group (never to hide anyone), and run `vetSummary` on every generated summary after the independent support check, passing the receipts that weaken a score as `counterEvidenceReceiptIds`, and regenerate or withhold any summary that is not `complete`.

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t9`

- [ ] **Step 1: Write the failing test(s)**

Create `packages/core/test/evidence-set.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { confidence } from "../src/scoring";
import {
  MAX_APPROVED_RECEIPTS,
  MIN_RECEIPTS_BOUNDS,
  checkApprovalCapacity,
  evidenceSufficiency,
  groupBySource,
  groupBySufficiency,
  neutralOrder,
  selectHighlights,
  type HighlightInput,
} from "../src/evidence-set";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `r${i + 1}`);

describe("constants", () => {
  it("fix the cap at 12 receipts and the per-job minimum at 1 to 4", () => {
    expect(MAX_APPROVED_RECEIPTS).toBe(12);
    expect(MIN_RECEIPTS_BOUNDS).toEqual({ min: 1, max: 4 });
  });
});

describe("checkApprovalCapacity", () => {
  it("allows a new approval while fewer than 12 are approved", () => {
    expect(checkApprovalCapacity([], "new")).toEqual({ ok: true });
    expect(checkApprovalCapacity(ids(11), "new")).toEqual({ ok: true });
  });
  it("refuses the 13th approval", () => {
    expect(checkApprovalCapacity(ids(12), "new")).toEqual({ ok: false, reason: "cap_reached" });
  });
  it("does not use a new slot for a receipt that is already approved", () => {
    expect(checkApprovalCapacity(ids(12), "r5")).toEqual({ ok: true });
  });
  it("fails closed on a corrupt approved list", () => {
    expect(checkApprovalCapacity(["a", "b", "a"], "c")).toEqual({ ok: false, reason: "duplicate_ids" });
    expect(checkApprovalCapacity(ids(13), "r5")).toEqual({ ok: false, reason: "cap_reached" });
    expect(checkApprovalCapacity(ids(13), "new")).toEqual({ ok: false, reason: "cap_reached" });
  });
});

describe("evidenceSufficiency", () => {
  it("compares usable receipts with the minimum, inclusive", () => {
    expect(evidenceSufficiency(0, 1)).toBe("not_enough");
    expect(evidenceSufficiency(1, 1)).toBe("enough");
    expect(evidenceSufficiency(1, 2)).toBe("not_enough");
    expect(evidenceSufficiency(2, 2)).toBe("enough");
    expect(evidenceSufficiency(12, 4)).toBe("enough");
    expect(evidenceSufficiency(3, 4)).toBe("not_enough");
  });
  it("rejects a minimum outside 1 to 4 or not an integer", () => {
    for (const bad of [0, 5, -1, 1.5, NaN, Infinity]) {
      expect(() => evidenceSufficiency(3, bad), String(bad)).toThrow(/minimum receipts/);
    }
    expect(() => evidenceSufficiency(3, "2" as unknown as number)).toThrow(/minimum receipts/);
  });
  it("rejects an invalid usable count", () => {
    for (const bad of [-1, 1.5, NaN, Infinity, 2 ** 53]) {
      expect(() => evidenceSufficiency(bad, 2), String(bad)).toThrow(/usable receipt count/);
    }
  });
});

describe("groupBySufficiency", () => {
  const people = [
    { id: "a", usableReceipts: 3 },
    { id: "b", usableReceipts: 1 },
    { id: "c", usableReceipts: 2 },
    { id: "d", usableReceipts: 0 },
  ];
  it("puts everyone in exactly one list and keeps the original order", () => {
    const g = groupBySufficiency(people, 2);
    expect(g.enough.map((p) => p.id)).toEqual(["a", "c"]);
    expect(g.notEnough.map((p) => p.id)).toEqual(["b", "d"]);
    expect([...g.enough, ...g.notEnough].map((p) => p.id).sort()).toEqual(["a", "b", "c", "d"]);
  });
  it("never drops anyone, whatever the minimum", () => {
    for (const min of [1, 2, 3, 4]) {
      const g = groupBySufficiency(people, min);
      expect(g.enough.length + g.notEnough.length, String(min)).toBe(4);
    }
  });
  it("moves candidates between lists as the minimum changes", () => {
    expect(groupBySufficiency(people, 1).notEnough.map((p) => p.id)).toEqual(["d"]);
    expect(groupBySufficiency(people, 4).enough.map((p) => p.id)).toEqual([]);
  });
  it("rejects an invalid minimum even for an empty list", () => {
    expect(() => groupBySufficiency([], 0)).toThrow(/minimum receipts/);
  });
});

describe("groupBySource", () => {
  it("groups in first-seen order and keeps item order", () => {
    const g = groupBySource([
      { sourceId: "yt", n: 1 },
      { sourceId: "gh", n: 2 },
      { sourceId: "yt", n: 3 },
    ]);
    expect(g).toEqual([
      { sourceId: "yt", items: [{ sourceId: "yt", n: 1 }, { sourceId: "yt", n: 3 }] },
      { sourceId: "gh", items: [{ sourceId: "gh", n: 2 }] },
    ]);
  });
  it("handles ids that look like object internals", () => {
    expect(groupBySource([{ sourceId: "__proto__" }, { sourceId: "__proto__" }])).toEqual([
      { sourceId: "__proto__", items: [{ sourceId: "__proto__" }, { sourceId: "__proto__" }] },
    ]);
  });
  it("returns nothing for nothing", () => {
    expect(groupBySource([])).toEqual([]);
  });
});

describe("many receipts from one source add depth, not independent confirmation", () => {
  it("twelve direct receipts from one source are not high confidence", () => {
    const twelve = ids(12).map((id) => ({ sourceId: "one-channel", direct: true, id }));
    expect(groupBySource(twelve)).toHaveLength(1);
    expect(confidence(twelve)).toBe("medium");
  });
  it("the same receipts across two sources are high confidence", () => {
    const mixed = ids(12).map((id, i) => ({ sourceId: i < 6 ? "a" : "b", direct: true, id }));
    expect(confidence(mixed)).toBe("high");
  });
});

describe("neutralOrder", () => {
  const people = ids(40);
  it("is a permutation: everyone appears exactly once", () => {
    const out = neutralOrder(people, "session-1");
    expect(out).toHaveLength(40);
    expect([...out].sort()).toEqual([...people].sort());
  });
  it("is the same for the same seed, whatever order the ids are supplied in", () => {
    const a = neutralOrder(people, "session-1");
    expect(neutralOrder([...people].reverse(), "session-1")).toEqual(a);
    expect(neutralOrder([...people.slice(20), ...people.slice(0, 20)], "session-1")).toEqual(a);
  });
  it("differs between seeds", () => {
    const a = neutralOrder(people, "session-1");
    const b = neutralOrder(people, "session-2");
    expect(b).not.toEqual(a);
    expect([...b].sort()).toEqual([...a].sort());
  });
  it("does not leave the list in the supplied order", () => {
    expect(neutralOrder(people, "session-1")).not.toEqual(people);
    expect(neutralOrder(people, "session-1")).not.toEqual([...people].reverse());
  });
  it("spreads who comes first across many seeds", () => {
    const firsts = new Set<string>();
    for (let i = 0; i < 60; i++) firsts.add(neutralOrder(people, `s${i}`)[0]!);
    expect(firsts.size).toBeGreaterThan(15);
  });
  it("handles nothing and one", () => {
    expect(neutralOrder([], "s")).toEqual([]);
    expect(neutralOrder(["only"], "s")).toEqual(["only"]);
  });
  it("rejects a missing seed and duplicate ids", () => {
    expect(() => neutralOrder(people, "")).toThrow(/session seed/);
    expect(() => neutralOrder(people, undefined as unknown as string)).toThrow(/session seed/);
    expect(() => neutralOrder(["a", "b", "a"], "s")).toThrow(/duplicate candidate ids/);
  });
});

const d = (s: string) => new Date(s);
const item = (over: Partial<HighlightInput> & { receiptId: string }): HighlightInput => ({
  sourceId: "s1",
  evidenceDate: null,
  setsScoreFor: [],
  weakensScoreFor: [],
  ...over,
});
const asObject = (m: Map<string, string[]>) => Object.fromEntries(m);

describe("selectHighlights", () => {
  it("highlights a receipt that set a score", () => {
    expect(asObject(selectHighlights([item({ receiptId: "a", setsScoreFor: ["ai_tool_depth"] })]))).toEqual({ a: ["set_score"] });
  });
  it("highlights a receipt that weakens a score", () => {
    expect(asObject(selectHighlights([item({ receiptId: "a", weakensScoreFor: ["shipped_work"] })]))).toEqual({ a: ["weakens_score"] });
  });
  it("lists every reason that applies, in a fixed order", () => {
    const got = selectHighlights([
      item({ receiptId: "a", evidenceDate: d("2026-08-01"), setsScoreFor: ["x"], weakensScoreFor: ["y"] }),
      item({ receiptId: "b", evidenceDate: d("2026-03-01") }),
    ]);
    expect(asObject(got)).toEqual({ a: ["set_score", "weakens_score", "newest"] });
  });
  it("marks the newest receipt of a source with at least two dated receipts", () => {
    const got = selectHighlights([
      item({ receiptId: "old", evidenceDate: d("2026-02-03") }),
      item({ receiptId: "new", evidenceDate: d("2026-08-14") }),
      item({ receiptId: "mid", evidenceDate: d("2026-06-20") }),
    ]);
    expect(asObject(got)).toEqual({ new: ["newest"] });
  });
  it("does not call the only receipt of a source the newest", () => {
    expect(selectHighlights([item({ receiptId: "only", evidenceDate: d("2026-08-14") })]).size).toBe(0);
  });
  it("needs two DATED receipts: an undated one does not make the dated one newest", () => {
    const got = selectHighlights([
      item({ receiptId: "dated", evidenceDate: d("2026-08-14") }),
      item({ receiptId: "undated", evidenceDate: null }),
    ]);
    expect(got.size).toBe(0);
  });
  it("an undated receipt is never the newest", () => {
    const got = selectHighlights([
      item({ receiptId: "a", evidenceDate: d("2026-01-01") }),
      item({ receiptId: "b", evidenceDate: d("2026-02-01") }),
      item({ receiptId: "u", evidenceDate: null }),
    ]);
    expect(asObject(got)).toEqual({ b: ["newest"] });
  });
  it("marks every receipt tied for newest", () => {
    const got = selectHighlights([
      item({ receiptId: "a", evidenceDate: d("2026-08-14") }),
      item({ receiptId: "b", evidenceDate: d("2026-08-14") }),
      item({ receiptId: "c", evidenceDate: d("2026-01-01") }),
    ]);
    expect(asObject(got)).toEqual({ a: ["newest"], b: ["newest"] });
  });
  it("judges newest within each source separately", () => {
    const got = selectHighlights([
      item({ receiptId: "y1", sourceId: "yt", evidenceDate: d("2026-02-01") }),
      item({ receiptId: "y2", sourceId: "yt", evidenceDate: d("2026-04-01") }),
      item({ receiptId: "g1", sourceId: "gh", evidenceDate: d("2025-01-01") }),
      item({ receiptId: "g2", sourceId: "gh", evidenceDate: d("2025-03-01") }),
    ]);
    expect(asObject(got)).toEqual({ y2: ["newest"], g2: ["newest"] });
  });
  it("gives the same answer whatever the input order", () => {
    const base = [
      item({ receiptId: "a", evidenceDate: d("2026-02-01"), setsScoreFor: ["x"] }),
      item({ receiptId: "b", evidenceDate: d("2026-04-01") }),
      item({ receiptId: "c", sourceId: "s2", weakensScoreFor: ["y"] }),
    ];
    const forward = asObject(selectHighlights(base));
    expect(asObject(selectHighlights([...base].reverse()))).toEqual(forward);
    expect(forward).toEqual({ a: ["set_score"], b: ["newest"], c: ["weakens_score"] });
  });
  it("leaves out receipts with no reason", () => {
    const got = selectHighlights([item({ receiptId: "plain" }), item({ receiptId: "x", setsScoreFor: ["d"] })]);
    expect([...got.keys()]).toEqual(["x"]);
  });
  it("rejects duplicate receipt ids and invalid dates", () => {
    expect(() => selectHighlights([item({ receiptId: "a" }), item({ receiptId: "a" })])).toThrow(/duplicate receipt id a/);
    expect(() => selectHighlights([item({ receiptId: "a", evidenceDate: new Date("nope") })])).toThrow(/invalid evidence date for a/);
  });
});
```

Create `packages/core/test/evidence-summary.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { vetSummary, type DropReason, type SummaryLine, type SummarySection } from "../src/evidence-summary";

const ctx = { approvedReceiptIds: ["r1", "r2"], hiddenTerms: ["Sam Rivera", "Northfield"] };
const line = (text: string, citations: string[] = ["r1"], section: SummarySection = "shows"): SummaryLine => ({ text, citations, section });
const reason = (l: SummaryLine, c = ctx): DropReason | "kept" => {
  const r = vetSummary([l], c);
  return r.dropped[0]?.reason ?? "kept";
};

describe("vetSummary keeps traceable, neutral lines", () => {
  it("keeps ordinary evidence statements in order", () => {
    const lines = [
      line("Escalations to tier 2 fell from 18.4% to 12.7% over six weeks."),
      line("The newest evidence is about 2 years 8 months old.", ["r2"]),
      line("Tests a router against three models on a labelled set.", ["r1", "r2"]),
    ];
    const r = vetSummary(lines, ctx);
    expect(r.kept).toEqual(lines);
    expect(r.dropped).toEqual([]);
    expect(r.complete).toBe(true);
  });
  it("returns nothing for nothing", () => {
    expect(vetSummary([], ctx)).toEqual({ kept: [], dropped: [], complete: true, uncoveredCounterEvidence: [] });
  });
  it("does not mistake ordinary words for banned ones", () => {
    for (const t of ["Reads the message queue and manages the average load.", "Shows a stage and a storage layer.", "Shortens each reply and rewrites the template."]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});

describe("each rule drops on its own", () => {
  it("empty or blank text", () => {
    expect(reason(line(""))).toBe("empty");
    expect(reason(line("   \n\t "))).toBe("empty");
    expect(reason({ text: undefined as unknown as string, citations: ["r1"], section: "shows" })).toBe("empty");
  });
  it("a missing or unknown section", () => {
    expect(reason({ text: "A neutral statement.", citations: ["r1"], section: "other" as unknown as SummarySection })).toBe("invalid_section");
    expect(reason({ text: "A neutral statement.", citations: ["r1"] } as unknown as SummaryLine)).toBe("invalid_section");
    expect(reason(line("A neutral statement.", ["r1"], "does_not_show"))).toBe("kept");
  });
  it("no citations", () => {
    expect(reason(line("A neutral statement.", []))).toBe("no_citation");
    expect(reason({ text: "A neutral statement.", citations: undefined as unknown as string[], section: "shows" })).toBe("no_citation");
  });
  it("a citation to a receipt that is not approved", () => {
    expect(reason(line("A neutral statement.", ["r9"]))).toBe("unknown_citation");
    expect(reason(line("A neutral statement.", ["r1", "r9"]))).toBe("unknown_citation");
  });
  it("a term the candidate hid, with word boundaries and case ignored", () => {
    expect(reason(line("Sam Rivera reviewed the failures."))).toBe("hidden_term");
    expect(reason(line("SAM   RIVERA reviewed them."))).toBe("hidden_term");
    expect(reason(line("Reviewed with northfield's team."))).toBe("hidden_term");
    expect(reason(line("Reviewed with Northfielder staff."))).toBe("kept");
    expect(reason(line("Reviewed with Unorthfield staff."))).toBe("kept");
    expect(reason(line("Built a sample Rivera-free tool."))).toBe("kept");
  });
  it("a hidden term hidden by invisible characters or full-width letters", () => {
    expect(reason(line("Sam\u200b Rivera reviewed it."))).toBe("hidden_term");
    expect(reason(line("Nor\u00adthfield did it."))).toBe("hidden_term");
    for (const c of ["\u00ad", "\u200b", "\u200c", "\u200d", "\u200e", "\u200f", "\u2060", "\ufeff"]) {
      expect(reason(line(`Nor${c}thfield built it.`)), JSON.stringify(c)).toBe("hidden_term");
    }
    expect(reason(line("\uff2e\uff4f\uff52\uff54\uff48\uff46\uff49\uff45\uff4c\uff44 did it."))).toBe("hidden_term");
  });
  it("every recommendation word, on its own", () => {
    const words = [
      "recommend", "recommends", "recommended", "recommending", "recommendation", "recommendations",
      "hire", "hires", "hired", "hiring", "reject", "rejects", "rejected", "rejecting", "rejection", "rejections",
      "qualified", "unqualified", "shortlist", "shortlisted",
    ];
    for (const w of words) expect(reason(line(`Notes about ${w} in the video.`)), w).toBe("recommendation_language");
  });
  it("every judging adjective and every judged noun", () => {
    for (const adj of ["best", "top", "strong", "weak", "ideal", "perfect", "poor", "good", "bad", "great"]) {
      expect(reason(line(`A ${adj} candidate for support work.`)), adj).toBe("recommendation_language");
    }
    for (const noun of ["candidate", "fit", "match", "hire", "applicant"]) {
      expect(reason(line(`A strong ${noun} overall.`)), noun).toBe("recommendation_language");
    }
  });
  it("worth-your-time and should-be phrasings", () => {
    for (const w of ["your", "the", "a"]) expect(reason(line(`Worth ${w} time.`)), w).toBe("recommendation_language");
    for (const v of ["contact", "contacted", "interview", "interviewed", "hire", "hired", "advance", "advanced", "pass", "passed"]) {
      expect(reason(line(`This person should ${v}.`)), `should ${v}`).toBe("recommendation_language");
      expect(reason(line(`This person should be ${v}.`)), `should be ${v}`).toBe("recommendation_language");
    }
  });
  it("every protected-characteristic word, on its own", () => {
    const words = [
      "gender", "sex", "sexual", "orientation", "transgender", "male", "female", "woman", "women",
      "race", "racial", "ethnic", "ethnicity", "nationality", "citizenship", "immigrant", "immigration",
      "religion", "religious", "disabled", "disability", "pregnant", "pregnancy", "married", "marital", "veteran",
      "age", "aged", "young", "younger", "youth", "elderly",
    ];
    for (const w of words) expect(reason(line(`Mentions ${w} in the video.`)), w).toBe("protected_trait_language");
    expect(reason(line("Refers to national origin."))).toBe("protected_trait_language");
  });
});

describe("order of reasons and handling of a mixed batch", () => {
  it("reports the first failing check", () => {
    expect(reason(line("", []))).toBe("empty");
    expect(reason(line("We recommend this.", []))).toBe("no_citation");
    expect(reason(line("We recommend this.", ["r9"]))).toBe("unknown_citation");
    expect(reason(line("Sam Rivera, we recommend this."))).toBe("hidden_term");
    expect(reason(line("We recommend a young person."))).toBe("recommendation_language");
  });
  it("keeps good lines and reports every dropped one with its reason", () => {
    const good = line("Builds a two-stage router.");
    const bad1 = line("We recommend this person.");
    const bad2 = line("No citation here.", []);
    const r = vetSummary([bad1, good, bad2], ctx);
    expect(r.kept).toEqual([good]);
    expect(r.dropped).toEqual([
      { line: bad1, reason: "recommendation_language" },
      { line: bad2, reason: "no_citation" },
    ]);
  });
});

describe("counter-evidence coverage survives vetting", () => {
  const withCounter = (ids: string[]) => ({ ...ctx, counterEvidenceReceiptIds: ids });
  const positive = line("Builds a two-stage router.", ["r1"]);
  const gap = (text: string, ids: string[]) => line(text, ids, "does_not_show");
  it("is complete when nothing is required", () => {
    expect(vetSummary([positive], ctx)).toMatchObject({ complete: true, uncoveredCounterEvidence: [] });
    expect(vetSummary([positive], withCounter([]))).toMatchObject({ complete: true, uncoveredCounterEvidence: [] });
  });
  it("is complete when a kept does-not-show line cites each required receipt", () => {
    const counter = gap("A later update shows escalations rising again.", ["r2"]);
    expect(vetSummary([positive, counter], withCounter(["r2"]))).toMatchObject({ complete: true, uncoveredCounterEvidence: [] });
  });
  it("is incomplete when the only does-not-show line citing the counter-evidence is dropped, even though positive lines remain", () => {
    const counter = gap("The hiring workflow shipped without a held-out test set.", ["r2"]);
    const r = vetSummary([positive, counter], withCounter(["r2"]));
    expect(r.kept).toEqual([positive]);
    expect(r.dropped.map((d) => d.reason)).toEqual(["recommendation_language"]);
    expect(r.complete).toBe(false);
    expect(r.uncoveredCounterEvidence).toEqual(["r2"]);
  });
  it("a positive line citing the same receipt does not count as coverage", () => {
    const positiveOnR2 = line("The router shipped to production.", ["r2"], "shows");
    const counter = gap("The hiring workflow shipped without a held-out test set.", ["r2"]);
    const r = vetSummary([positiveOnR2, counter], withCounter(["r2"]));
    expect(r.kept).toEqual([positiveOnR2]);
    expect(r.complete).toBe(false);
    expect(r.uncoveredCounterEvidence).toEqual(["r2"]);
  });
  it("lists only the uncovered receipts, once each", () => {
    const counter = gap("A later update shows escalations rising again.", ["r2"]);
    const r = vetSummary([counter], withCounter(["r1", "r2", "r1"]));
    expect(r.uncoveredCounterEvidence).toEqual(["r1"]);
    expect(r.complete).toBe(false);
  });
  it("rejects a required receipt that is not approved", () => {
    expect(() => vetSummary([positive], withCounter(["r9"]))).toThrow(/counter-evidence receipt r9 is not approved/);
  });
});

describe("hidden term handling", () => {
  it("rejects empty or non-string hidden terms instead of matching everything", () => {
    for (const bad of ["", "   ", "\u200b"]) {
      expect(() => vetSummary([line("x")], { ...ctx, hiddenTerms: [bad] }), JSON.stringify(bad)).toThrow(/non-empty/);
    }
    expect(() => vetSummary([line("x")], { ...ctx, hiddenTerms: [42 as unknown as string] })).toThrow(/non-empty/);
  });
  it("treats regular-expression characters in a term literally", () => {
    const c = { approvedReceiptIds: ["r1"], hiddenTerms: ["A.B (Co)"] };
    expect(reason(line("Worked with A.B (Co) daily."), c)).toBe("hidden_term");
    expect(reason(line("Worked with AxB (Co) daily."), c)).toBe("kept");
  });
  it("works with no hidden terms", () => {
    expect(reason(line("A neutral statement."), { approvedReceiptIds: ["r1"], hiddenTerms: [] })).toBe("kept");
  });
});

describe("invisible characters of every kind cannot split a hidden term", () => {
  // An independent list of Unicode default-ignorable code points (all of them render as nothing).
  const codePoints: number[] = [
    0x00ad, 0x034f, 0x061c, 0x115f, 0x1160, 0x17b4, 0x17b5, 0x180b, 0x180c, 0x180d, 0x180e, 0x180f,
    ...Array.from({ length: 5 }, (_, i) => 0x200b + i), 0x200f, ...Array.from({ length: 5 }, (_, i) => 0x202a + i),
    ...Array.from({ length: 5 }, (_, i) => 0x2060 + i), ...Array.from({ length: 10 }, (_, i) => 0x2066 + i), 0x3164,
    ...Array.from({ length: 16 }, (_, i) => 0xfe00 + i), 0xfeff, 0xffa0, 0xfff0, 0xfff8, 0x1bca0, 0x1bca3, 0x1d173, 0x1d17a,
    0xe0001, 0xe0020, 0xe0041, 0xe007f, 0xe0100, 0xe01ef,
  ];
  it("each one, inside a term and at its edges", () => {
    for (const cp of codePoints) {
      const c = String.fromCodePoint(cp);
      expect(reason(line(`Nor${c}thfield built it.`)), cp.toString(16)).toBe("hidden_term");
      expect(reason(line(`${c}Northfield built it.`)), cp.toString(16)).toBe("hidden_term");
      expect(reason(line(`Sam${c} Rivera reviewed it.`)), cp.toString(16)).toBe("hidden_term");
    }
  });
  it("several invisible characters in one term are all removed", () => {
    const z = String.fromCodePoint(0x200b), j = String.fromCodePoint(0x2060), w = String.fromCodePoint(0x2063);
    expect(reason(line(`N${z}o${j}r${w}t${z}h${j}f${w}i${z}e${j}l${w}d built it.`))).toBe("hidden_term");
    expect(reason(line(`${z}${z}${z}Northfield${j}${j}${j} built it.`))).toBe("hidden_term");
    const ctx3 = { ...ctx, hiddenTerms: [`N${z}o${j}r${w}thfield`] };
    expect(reason(line("Northfield built it."), ctx3)).toBe("hidden_term");
  });
  it("a hidden term supplied with invisible characters still matches plain text", () => {
    const ctx2 = { ...ctx, hiddenTerms: ["Nor" + String.fromCodePoint(0x2063) + "thfield", "Sam" + String.fromCodePoint(0x034f) + " Rivera"] };
    expect(reason(line("Northfield built it."), ctx2)).toBe("hidden_term");
    expect(reason(line("Sam Rivera built it."), ctx2)).toBe("hidden_term");
  });
});

describe("explicit statements about a person's characteristics and standing", () => {
  it("every additional characteristic word, on its own", () => {
    const words = [
      "gay", "lesbian", "bisexual", "homosexual", "heterosexual", "queer", "nonbinary", "non-binary",
      "christian", "muslim", "jewish", "hindu", "buddhist", "sikh", "atheist", "catholic", "islamic",
      "handicapped", "deaf", "blind", "wheelchair", "autistic", "autism", "adhd", "dyslexia", "dyslexic",
      "divorced", "widowed",
    ];
    for (const w of words) expect(reason(line(`Mentions ${w} in the video.`)), w).toBe("protected_trait_language");
  });
  it("plain statements about the person", () => {
    for (const t of [
      "This person is gay.", "This person is blind.", "This person is older.", "This person is a man.", "She was a girl.",
      "The candidate is very old.", "The applicant is quite a bit older.", "He is middle-aged.", "They were the oldest.",
      "Those are men.", "It is a boy.",
    ]) {
      expect(reason(line(t)), t).toBe("protected_trait_language");
    }
  });
  it("ordinary evidence wording about work or recency stays", () => {
    for (const t of [
      "The newest evidence is about 2 years 8 months old.", "The evidence is older than 24 months.", "The repo is old and unmaintained.",
      "Builds a man-in-the-middle proxy for testing.", "The mansion-sized dataset has 40 million rows.",
      "Fitted a regression model to the ticket data.", "Fitting the classifier took three hours.",
    ]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});

describe("judgement of fit or standing, with no other banned word present", () => {
  it("standalone fit and its forms", () => {
    for (const t of ["This person is a fit for the role.", "It fits the role.", "A fit.", "Not a fit."]) {
      expect(reason(line(t)), t).toBe("recommendation_language");
    }
  });
  it("every shortlist form and suitability wording", () => {
    for (const w of ["shortlist", "shortlists", "shortlisted", "shortlisting", "short-list", "short-listed", "suitable", "unsuitable", "suitability"]) {
      expect(reason(line(`Mentions ${w} here.`)), w).toBe("recommendation_language");
    }
    expect(reason(line("Shortlisting this person is advised."))).toBe("recommendation_language");
  });
});

describe("accents and invisible characters between a letter and its mark", () => {
  const mark = String.fromCodePoint(0x0301); // combining acute
  const cgj = String.fromCodePoint(0x034f); // combining grapheme joiner (default-ignorable)
  const jose = { ...ctx, hiddenTerms: ["Jos" + String.fromCodePoint(0xe9) + " Rivera"] };
  it("matches a hidden accented name however the text spells the accent", () => {
    for (const text of [
      `Jos${String.fromCodePoint(0xe9)} Rivera built the router.`, // precomposed
      `Jose${mark} Rivera built the router.`, // decomposed
      `Jose${cgj}${mark} Rivera built the router.`, // invisible character between base and mark
      `Jose${cgj} Rivera built the router.`,
      "Jose Rivera built the router.", // accent dropped
      `JOSE${mark} RIVERA built the router.`,
    ]) {
      expect(reason(line(text), jose), JSON.stringify(text)).toBe("hidden_term");
    }
  });
  it("matches a plain hidden name against accented or interrupted text, and an interrupted term against plain text", () => {
    const plain = { ...ctx, hiddenTerms: ["Jose Rivera"] };
    expect(reason(line(`Jos${String.fromCodePoint(0xe9)} Rivera built it.`), plain)).toBe("hidden_term");
    expect(reason(line(`Jose${cgj}${mark} Rivera built it.`), plain)).toBe("hidden_term");
    const odd = { ...ctx, hiddenTerms: [`Jose${cgj}${mark} Rivera`] };
    expect(reason(line("Jose Rivera built it."), odd)).toBe("hidden_term");
    expect(reason(line(`Jos${String.fromCodePoint(0xe9)} Rivera built it.`), odd)).toBe("hidden_term");
  });
  it("still respects word boundaries after accents are dropped", () => {
    expect(reason(line(`Joseph${mark} Rivera built it.`), { ...ctx, hiddenTerms: ["Jose Rivera"] })).toBe("kept");
  });
});

describe("ranking people is rejected; ranking things is not", () => {
  it("person-directed ranking constructions", () => {
    for (const t of [
      "This candidate ranks first among all applicants.", "This person is ranked #1.", "She is the top-ranked applicant.",
      "Ranking the candidates puts this one ahead.", "The highest scored individual is this one.", "They are first among the applicants.",
      "The best rated person overall.", "Last of the candidates.", "People are ranked by this score.",
    ]) {
      expect(reason(line(t)), t).toBe("recommendation_language");
    }
  });
  it("technical and ordinary uses of rank stay", () => {
    for (const t of [
      "Builds a ranking model for search results.", "Ranks documents by recency before answering.", "Reports the page rank of the help articles.",
      "Orders tickets by priority.",
    ]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});

describe("plain disclosures about race, ethnicity and birth", () => {
  it("statements about the person", () => {
    for (const t of [
      "The candidate is Black.", "The candidate is Hispanic.", "This person is a white man.", "She is Asian.", "He was Latino.",
      "The applicant is a Native American.", "They are Arab.", "The candidate was born in 1974.", "Born on March 3, 1981.",
      "Mentions a birthday.", "Lists a date of birth.", "Gives a birthplace.", "Shares their DOB.",
    ]) {
      expect(reason(line(t)), t).toBe("protected_trait_language");
    }
  });
  it("legitimate wording about work, colour and dates stays", () => {
    for (const t of [
      "The background colour is white.", "Wrote white papers on routing.", "Uses black-box tests for the router.",
      "The repo was created in 1974-style naming.", "Evidence dated 2024-03-05.", "The project was born at a hackathon.",
      "Reports a 31% drop in 2026.",
    ]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});

describe("genetic, medical, criminal and pay-history disclosures", () => {
  it("statements about the person", () => {
    for (const t of [
      "The candidate has a genetic predisposition to cancer.", "The candidate has a family medical history of cancer.",
      "A family history of heart disease.", "Shares genetic test results.", "Has a hereditary condition.", "They are predisposed to illness.",
      "The candidate was diagnosed last year.", "This person takes medication.", "The applicant had surgery in March.",
      "She has diabetes.", "He has HIV.", "The candidate discusses their mental health.", "The applicant is on medical leave.",
      "The candidate has a criminal record.", "He was convicted in 2015.", "She was arrested once.", "A felony conviction.",
      "Lists their salary history.", "Shares a pay history.",
    ]) {
      expect(reason(line(t)), t).toBe("protected_trait_language");
    }
  });
  it("technical and ordinary wording stays", () => {
    for (const t of [
      "Built a genetic algorithm to tune the router.", "Uses DNA-style sequence alignment for log matching.",
      "Writes a diagnosis report for failed deployments.", "The tool prescribes a fix for each error.",
      "Tracks the history of each support ticket.", "Cleans up the family of tests in the repo.",
    ]) {
      expect(reason(line(t)), t).toBe("kept");
    }
  });
});
```

- [ ] **Step 2: Run the test(s) to verify they fail**

Run: `npm test --workspace @truthboard/core -- evidence-set.test.ts evidence-summary.test.ts`
Expected: FAIL, the test files cannot resolve their `../src/...` modules.

- [ ] **Step 3: Write the implementation**

Create `packages/core/src/evidence-set.ts`:

```ts
import { createHash } from "node:crypto";

/**
 * Rules about the SET of approved evidence a candidate presents (spec 4b). These are pure helpers; the
 * adapters in later plans must call them inside the same transaction as the write they guard.
 */

/** The most approved receipts one candidate can have scored at a time. The candidate chooses which. */
export const MAX_APPROVED_RECEIPTS = 12;

/** Bounds for a job's "minimum usable receipts" setting. */
export const MIN_RECEIPTS_BOUNDS = { min: 1, max: 4 } as const;

export type CapacityResult = { ok: true } | { ok: false; reason: "cap_reached" | "duplicate_ids" };

/**
 * May `receiptId` be approved, given the candidate's currently approved receipt ids? Fails closed on a
 * corrupt list (duplicates, or already over the cap).
 */
export function checkApprovalCapacity(approvedIds: readonly string[], receiptId: string): CapacityResult {
  const distinct = new Set(approvedIds);
  if (distinct.size !== approvedIds.length) return { ok: false, reason: "duplicate_ids" };
  if (distinct.size > MAX_APPROVED_RECEIPTS) return { ok: false, reason: "cap_reached" };
  if (distinct.has(receiptId)) return { ok: true };
  return distinct.size < MAX_APPROVED_RECEIPTS ? { ok: true } : { ok: false, reason: "cap_reached" };
}

export type Sufficiency = "enough" | "not_enough";

function assertMinReceipts(min: number): void {
  if (!Number.isInteger(min) || min < MIN_RECEIPTS_BOUNDS.min || min > MIN_RECEIPTS_BOUNDS.max) {
    throw new Error("minimum receipts must be an integer from 1 to 4");
  }
}

/**
 * Is there enough usable evidence to judge a candidate against this job? This describes the evidence,
 * never the person: `not_enough` must only change which list a candidate is shown in, and a recruiter can
 * always open them.
 */
export function evidenceSufficiency(usableReceipts: number, minReceipts: number): Sufficiency {
  assertMinReceipts(minReceipts);
  if (!Number.isSafeInteger(usableReceipts) || usableReceipts < 0) {
    throw new Error("usable receipt count must be a non-negative integer");
  }
  return usableReceipts >= minReceipts ? "enough" : "not_enough";
}

/** Splits items into two lists. Every item appears in exactly one list, in its original order. */
export function groupBySufficiency<T extends { usableReceipts: number }>(
  items: readonly T[],
  minReceipts: number,
): { enough: T[]; notEnough: T[] } {
  assertMinReceipts(minReceipts);
  const enough: T[] = [];
  const notEnough: T[] = [];
  for (const item of items) {
    (evidenceSufficiency(item.usableReceipts, minReceipts) === "enough" ? enough : notEnough).push(item);
  }
  return { enough, notEnough };
}

/** Groups items by source, in first-seen order. Several items from one source are one source. */
export function groupBySource<T extends { sourceId: string }>(items: readonly T[]): { sourceId: string; items: T[] }[] {
  const bySource = new Map<string, T[]>();
  for (const item of items) {
    const list = bySource.get(item.sourceId);
    if (list) list.push(item);
    else bySource.set(item.sourceId, [item]);
  }
  return [...bySource].map(([sourceId, grouped]) => ({ sourceId, items: grouped }));
}

/**
 * The order candidates are listed in (spec 1a, 6). It depends only on the candidate ids and a seed that is
 * fixed for the recruiter's session: never on a score, an attribute of the person, or the order the
 * candidates were supplied in. Different seeds give different orders, so no one is favoured by position
 * across sessions. There is deliberately no function that orders candidates by score.
 */
export function neutralOrder(candidateIds: readonly string[], seed: string): string[] {
  if (typeof seed !== "string" || seed === "") throw new Error("a session seed is required");
  if (new Set(candidateIds).size !== candidateIds.length) throw new Error("duplicate candidate ids");
  const key = (id: string): string => createHash("sha256").update(JSON.stringify([seed, id])).digest("hex");
  return [...candidateIds]
    .map((id) => ({ id, k: key(id) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .map((x) => x.id);
}

export type HighlightReason = "set_score" | "weakens_score" | "newest";

export interface HighlightInput {
  receiptId: string;
  sourceId: string;
  evidenceDate: Date | null;
  /** Dimension ids whose score this receipt is the cited basis for. */
  setsScoreFor: readonly string[];
  /** Dimension ids whose score this receipt contradicts or weakens. */
  weakensScoreFor: readonly string[];
}

const REASON_ORDER: readonly HighlightReason[] = ["set_score", "weakens_score", "newest"];

/**
 * Highlights are chosen by rule, never by a model's taste: a receipt is highlighted only because it set a
 * score, weakens a score, or is the newest in a source that has at least two dated receipts. Receipts with
 * no reason are not in the result.
 */
export function selectHighlights(items: readonly HighlightInput[]): Map<string, HighlightReason[]> {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.receiptId)) throw new Error(`duplicate receipt id ${item.receiptId}`);
    seen.add(item.receiptId);
    if (item.evidenceDate !== null && Number.isNaN(item.evidenceDate.getTime())) {
      throw new Error(`invalid evidence date for ${item.receiptId}`);
    }
  }
  const newestTimeBySource = new Map<string, number>();
  for (const group of groupBySource(items)) {
    const times = group.items.flatMap((i) => (i.evidenceDate === null ? [] : [i.evidenceDate.getTime()]));
    if (times.length >= 2) newestTimeBySource.set(group.sourceId, Math.max(...times));
  }
  const out = new Map<string, HighlightReason[]>();
  for (const item of items) {
    const reasons = new Set<HighlightReason>();
    if (item.setsScoreFor.length > 0) reasons.add("set_score");
    if (item.weakensScoreFor.length > 0) reasons.add("weakens_score");
    const newest = newestTimeBySource.get(item.sourceId);
    if (item.evidenceDate !== null && newest !== undefined && item.evidenceDate.getTime() === newest) {
      reasons.add("newest");
    }
    if (reasons.size > 0) out.set(item.receiptId, REASON_ORDER.filter((r) => reasons.has(r)));
  }
  return out;
}
```

Create `packages/core/src/evidence-summary.ts`:

```ts
/**
 * Defence in depth for the AI-written evidence summary (spec 7.6). The primary controls are that the model
 * only ever sees approved, redacted evidence and that a person can open every cited receipt. This
 * deterministic backstop drops any line that is untraceable, recommends or judges the person, touches a
 * protected characteristic, or contains a term the candidate had hidden. It is a heuristic: it cannot
 * prove a line is acceptable, only reject lines that are clearly not.
 */

export type SummarySection = "shows" | "does_not_show";

export interface SummaryLine {
  text: string;
  /** Ids of approved receipts this line rests on. */
  citations: readonly string[];
  /** Which part of the summary the line belongs to. Counter-evidence is measured only in "does_not_show". */
  section: SummarySection;
}

export type DropReason =
  | "empty"
  | "invalid_section"
  | "no_citation"
  | "unknown_citation"
  | "hidden_term"
  | "recommendation_language"
  | "protected_trait_language";

export interface VetContext {
  approvedReceiptIds: readonly string[];
  /** Terms the redaction step hid (names, employers, channel names). Must be non-empty strings. */
  hiddenTerms: readonly string[];
  /**
   * Approved receipts that weaken or contradict a score. A summary in which no kept "does_not_show" line
   * still cites one of them is incomplete and must not be shown as is (spec 4b, 7.6).
   */
  counterEvidenceReceiptIds?: readonly string[];
}

export interface VetResult {
  kept: SummaryLine[];
  dropped: { line: SummaryLine; reason: DropReason }[];
  /** False when a required counter-evidence receipt is no longer cited by any kept "does_not_show" line. */
  complete: boolean;
  /** The required counter-evidence receipts no kept line cites. The caller regenerates or withholds. */
  uncoveredCounterEvidence: string[];
}

// Every Unicode default-ignorable code point (soft hyphen, joiners, variation selectors, invisible operators, tag
// characters, ...) renders as nothing, so a hidden name split by one must still match.
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;

/**
 * Canonical form for matching, applied identically to hidden terms and to summary text: decompose (NFKD), drop
 * default-ignorable characters and then combining marks (so an invisible character between a letter and its accent
 * cannot defeat matching, and accents never decide a match), lower-case, collapse whitespace.
 */
function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(INVISIBLE, "")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

const RECOMMENDATION: readonly RegExp[] = [
  /\brecommend(?:s|ed|ing|ation|ations)?\b/u,
  /\b(?:hire|hires|hired|hiring)\b/u,
  /\breject(?:s|ed|ing|ion|ions)?\b/u,
  /\b(?:un)?qualified\b/u,
  /\b(?:best|top|strong|weak|ideal|perfect|poor|good|bad|great)\s+(?:candidate|fit|match|hire|applicant)\b/u,
  /\bworth\s+(?:your|the|a)\s+time\b/u,
  /\bshort-?list(?:s|ed|ing)?\b/u,
  /\b(?:fit|fits)\b/u,
  /\b(?:un)?suitab(?:le|ility)\b/u,
  // Ranking a person: rank words next to person words in either order, plus "first among all applicants".
  /\b(?:candidates?|applicants?|person|people|individuals?|he|she|they)\b[^.]{0,40}\b(?:rank|ranks|ranked|ranking)\b/u,
  /\b(?:rank|ranks|ranked|ranking)\b[^.]{0,40}\b(?:candidates?|applicants?|person|people|individuals?)\b/u,
  /\b(?:top|highest|lowest|bottom|best|worst)[- ]?(?:ranked|rated|scored|scoring)\b/u,
  /\b(?:first|second|third|last|top|best)\s+(?:among|of)\s+(?:all\s+)?(?:the\s+)?(?:candidates|applicants|people)\b/u,
  /\bshould\s+(?:be\s+)?(?:contact|contacted|interview|interviewed|hire|hired|advance|advanced|pass|passed)\b/u,
];

const PROTECTED: readonly RegExp[] = [
  /\b(?:gender|sex|sexual|orientation|transgender|male|female|woman|women)\b/u,
  /\b(?:race|racial|ethnic|ethnicity|nationality|citizenship|immigrant|immigration)\b/u,
  /\bnational origin\b/u,
  /\b(?:religion|religious|disabled|disability|pregnant|pregnancy|married|marital|veteran)\b/u,
  /\b(?:age|aged|young|younger|youth|elderly)\b/u,
  /\b(?:gay|lesbian|bisexual|homosexual|heterosexual|queer|nonbinary|non-binary)\b/u,
  /\b(?:christian|muslim|jewish|hindu|buddhist|sikh|atheist|catholic|islamic)\b/u,
  /\b(?:handicapped|deaf|blind|wheelchair|autistic|autism|adhd|dyslexia|dyslexic)\b/u,
  /\b(?:divorced|widowed)\b/u,
  // Plain disclosures about a person: race or ethnicity as a description of them, and birth dates.
  /\b(?:person|candidate|applicant|individual|he|she|they)\s+(?:is|are|was|were)\s+(?:\w+\s+){0,2}(?:black|white|hispanic|latino|latina|latinx|asian|african|caucasian|indigenous|arab|native american|pacific islander|alaska native)\b/u,
  /\bborn\b[^.]{0,30}\b(?:19|20)\d\d\b/u,
  // Genetic information and family medical history (GINA) and health or medical conditions (ADA), about a person.
  /\bfamily (?:medical )?history\b/u,
  /\bgenetic (?:information|test|tests|testing|predisposition|disorder|disorders|condition|conditions|marker|markers|screening)\b/u,
  /\b(?:predisposition|predisposed|hereditary)\b/u,
  /\b(?:person|candidate|applicant|individual|he|she|they)\b[^.]{0,40}\b(?:genetic|genetics|dna|diagnos(?:is|ed)|medication|prescribed|prescription|surgery|illness|disease|cancer|diabetes|diabetic|hiv|epilepsy|mental health|medical (?:history|condition|leave))\b/u,
  // Criminal history and pay history, which several jurisdictions bar from hiring decisions.
  /\b(?:arrest|arrests|arrested|convicted|conviction|convictions|criminal record|criminal history|felony|felon)\b/u,
  /\b(?:salary|pay|compensation|wage|wages) history\b/u,
  /\b(?:birthday|birthdate|date of birth|dob|birthplace)\b/u,
  // Statements about a person that use an ordinary word for sex or age ("is a man", "the candidate is older").
  /\b(?:is|are|was|were)\s+(?:an?\s+)?(?:man|men|boy|girl|middle-aged)\b/u,
  /\b(?:person|candidate|applicant|individual|he|she|they)\s+(?:is|are|was|were)\s+(?:\w+\s+){0,4}(?:old|older|oldest)\b/u,
];

export function vetSummary(lines: readonly SummaryLine[], ctx: VetContext): VetResult {
  const approved = new Set(ctx.approvedReceiptIds);
  const hidden = ctx.hiddenTerms.map((term) => {
    const n = typeof term === "string" ? normalize(term) : "";
    if (n === "") throw new Error("hidden terms must be non-empty strings");
    return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(n)}(?![\\p{L}\\p{N}])`, "u");
  });
  const required = [...new Set(ctx.counterEvidenceReceiptIds ?? [])];
  for (const id of required) {
    if (!approved.has(id)) throw new Error(`counter-evidence receipt ${id} is not approved`);
  }
  const result: VetResult = { kept: [], dropped: [], complete: true, uncoveredCounterEvidence: [] };
  const drop = (line: SummaryLine, reason: DropReason): void => {
    result.dropped.push({ line, reason });
  };
  for (const line of lines) {
    const text = typeof line.text === "string" ? normalize(line.text) : "";
    if (text === "") drop(line, "empty");
    else if (line.section !== "shows" && line.section !== "does_not_show") drop(line, "invalid_section");
    else if (!Array.isArray(line.citations) || line.citations.length === 0) drop(line, "no_citation");
    else if (line.citations.some((id) => !approved.has(id))) drop(line, "unknown_citation");
    else if (hidden.some((re) => re.test(text))) drop(line, "hidden_term");
    else if (RECOMMENDATION.some((re) => re.test(text))) drop(line, "recommendation_language");
    else if (PROTECTED.some((re) => re.test(text))) drop(line, "protected_trait_language");
    else result.kept.push(line);
  }
  const covered = new Set(result.kept.filter((l) => l.section === "does_not_show").flatMap((l) => l.citations));
  result.uncoveredCounterEvidence = required.filter((id) => !covered.has(id));
  result.complete = result.uncoveredCounterEvidence.length === 0;
  return result;
}
```

- [ ] **Step 4: Run the test(s) and the typecheck to verify they pass**

Run: `npm test --workspace @truthboard/core -- evidence-set.test.ts evidence-summary.test.ts && npm run typecheck --workspace @truthboard/core`
Expected: every test PASSES; typecheck prints nothing and exits 0.

- [ ] **Step 5: Quick mutation check**

Copy the file (`cp packages/core/src/evidence-summary.ts /tmp/evidence-summary.ts.bak`), delete ONE guard clause the tests are meant to protect, run the test file(s), confirm at least one test FAILS, then copy the backup back and rerun to confirm green. (Task 10 runs the full systematic sweep; this catches an obviously toothless test early.)

- [ ] **Step 6: Commit**

```bash
git add packages/core/src/evidence-set.ts packages/core/src/evidence-summary.ts packages/core/test/evidence-set.test.ts packages/core/test/evidence-summary.test.ts
git commit -m "feat(core): evidence set rules, neutral order, highlight selection and summary vetting"
```

- [ ] **Step: Codex review (loop until clean)**

Run: `scripts/codex-review.sh "neutral order is a permutation that ignores input order and differs by seed, the 12-receipt cap fails closed (duplicates, over-cap lists, re-approval uses no new slot), sufficiency depends only on counts and never drops anyone, many receipts from one source stay one source for confidence, highlights follow only the three stated reasons and ignore input order, summary vetting drops uncited, unapproved-citation, hidden-term (word boundaries, invisible characters, full-width letters), recommendation and protected-characteristic lines with every banned word tested on its own, counter-evidence coverage checked after vetting, measured only on does-not-show lines (a dropped line cannot leave a one-sided summary, and a positive line citing the same receipt does not count), every invisible character that hides a term, and no test derives its expectation from the code under test" "$(cat .git/task-base-t9)"`
Expected: exit code 0 and first line `CLEAN`. Exit 1 means findings: fix every one (or write down in the commit message why a finding is wrong), commit, and rerun the SAME command. It reviews the cumulative diff since the task began, so each rerun covers the original work plus all fixes. Exit 2 means the review itself failed (read the diagnostics path it prints); fix the cause and rerun. A task is not done until this exits 0.

### Task 10: Public surface, mutation sweep and slice-wide verification

**Spec:** 11.1, 11.5, 11.6.

**Files:**
- Create: `packages/core/test/public-api.test.ts`
- Create: `packages/core/src/index.ts`
- Create: `packages/core/scripts/mutate.py`
- Modify: `package.json` (add the `mutate` script), `.github/workflows/ci.yml` (add the sweep step)

**Interfaces:**
- Consumes: Tasks 2 to 9.
- Produces: the `@truthboard/core` public API for Plans 2 to 7, and `scripts/mutate.py`, a permanent quality gate that first requires the unmodified suite to pass, then removes each protection in turn and requires a test ASSERTION to fail (it self-tests its own classifier first).

- [ ] **Step 0: Record the base commit for the review**

Run: `git rev-parse HEAD > .git/task-base-t10`

- [ ] **Step 1: Write the failing public-API test**

Every function and constant that later plans are told to use must be importable from the package entry point. Create `packages/core/test/public-api.test.ts`:


```ts
import { describe, expect, it } from "vitest";
import * as api from "../src/index";

// Everything later plans and adapters are told to use must be importable from the package entry point.
const FUNCTIONS = [
  // scoring
  "buildDimensionSet", "normalizeWeights", "evidenceScore", "confidence",
  // evidence dates
  "resolveWorkDate", "addMonthsUTC", "recencyBand", "nextBoundary", "receiptDate", "validUntil",
  // versions
  "isVersion", "isGeneration", "assertVersion", "nextVersion",
  // evaluation
  "approvedInputSetHash", "selectValid", "publishDecision",
  // receipts
  "claimHash", "recordValidation", "approve", "reject", "withdraw", "invalidate", "reviseReceipt", "isScorable",
  // compliance
  "decideEligibility",
  // authorization
  "decideEmployerRead", "decideCandidateSelfAccess", "decideReveal",
  // evidence set and summary
  "checkApprovalCapacity", "evidenceSufficiency", "groupBySufficiency", "groupBySource", "selectHighlights", "vetSummary", "neutralOrder",
  // egress
  "isPublicIp", "pickPinnedAddress", "validateVideoUrl", "validateRedirect", "validateGenericHttpsUrl",
] as const;

const VALUES = ["CORE_DIMENSION_IDS", "CORE_DIMENSIONS", "BOUNDS", "US_STATE_CODES", "BLOCKED_IPV4_CIDRS", "BLOCKED_IPV6_CIDRS", "MAX_APPROVED_RECEIPTS", "MIN_RECEIPTS_BOUNDS"] as const;

describe("public API", () => {
  it("exports every function that adapters are required to use", () => {
    for (const name of FUNCTIONS) expect(typeof (api as Record<string, unknown>)[name], name).toBe("function");
  });
  it("exports the shared constants", () => {
    for (const name of VALUES) expect((api as Record<string, unknown>)[name], name).toBeDefined();
  });
  it("the version helpers work through the entry point", () => {
    expect(api.nextVersion(1, "x")).toBe(2);
    expect(() => api.nextVersion(Number.MAX_SAFE_INTEGER, "x")).toThrow(/exhausted/);
  });
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `npm test --workspace @truthboard/core -- public-api.test.ts`
Expected: FAIL, `../src/index` cannot be resolved.

- [ ] **Step 3: Create the barrel export**

Create `packages/core/src/index.ts`:


```ts
export * from "./scoring";
export * from "./evidence-date";
export * from "./evaluation";
export * from "./versions";
export * from "./receipt-state";
export * from "./authz";
export * from "./egress";
export * from "./eligibility";
export * from "./evidence-set";
export * from "./evidence-summary";
```

- [ ] **Step 4: Create the mutation sweep**

Create `packages/core/scripts/mutate.py`:


```python
"""Mutation sweep: remove one protection at a time; every mutation MUST make a test ASSERTION fail.
Run from packages/core:
    python3 scripts/mutate.py              # run the sweep (self-tests the classifier first)
    python3 scripts/mutate.py --selftest   # classifier self-tests only
Before any mutation the UNMODIFIED suite must pass with a nonempty report; otherwise every mutation
would look "killed". Exit 1 if the baseline fails, any mutation survives, a pattern is not found, or a
run fails WITHOUT an assertion failure (a crash inside a test, an import/syntax error, a timeout or
missing results prove nothing).
"""
import json
import os
import pathlib
import subprocess
import sys
import tempfile


def classify(report):
    """Return 'killed' | 'survived' | 'errored' from a Vitest JSON report."""
    if not isinstance(report, dict) or "testResults" not in report:
        return "errored"
    results = report["testResults"]
    failed = [
        ar
        for tr in results
        for ar in tr.get("assertionResults", [])
        if ar.get("status") == "failed"
    ]
    for ar in failed:
        if any(str(m).lstrip().startswith("AssertionError") for m in ar.get("failureMessages", [])):
            return "killed"
    if failed or any(tr.get("status") == "failed" for tr in results) or report.get("success") is False:
        return "errored"
    return "survived"


def baseline_ok(returncode, report):
    """The unmodified suite must exit 0 with a successful, nonempty report."""
    return (
        returncode == 0
        and isinstance(report, dict)
        and report.get("success") is True
        and report.get("numTotalTests", 0) > 0
        and report.get("numFailedTests", 0) == 0
    )


def selftest():
    def t(status, msgs=None):
        return {"status": status, "title": "x", "failureMessages": msgs or []}

    cases = [
        ("assertion failure is killed", {"success": False, "testResults": [{"status": "failed", "assertionResults": [t("failed", ["AssertionError: expected 1 to be 2\n at x"])]}]}, "killed"),
        ("assertion + crash mix is killed", {"success": False, "testResults": [{"status": "failed", "assertionResults": [t("failed", ["TypeError: x"]), t("failed", ["AssertionError: y"])]}]}, "killed"),
        ("crash inside a test is errored", {"success": False, "testResults": [{"status": "failed", "assertionResults": [t("failed", ["TypeError: Cannot read properties of null"])]}]}, "errored"),
        ("import/syntax failure is errored", {"success": False, "testResults": [{"status": "failed", "message": "Transform failed", "assertionResults": []}]}, "errored"),
        ("all passing is survived", {"success": True, "testResults": [{"status": "passed", "assertionResults": [t("passed")]}]}, "survived"),
        ("missing results are errored", {}, "errored"),
        ("non-dict is errored", None, "errored"),
    ]
    base_cases = [
        ("baseline: passing nonempty suite is ok", (0, {"success": True, "numTotalTests": 5, "numFailedTests": 0}), True),
        ("baseline: nonzero exit is not ok", (1, {"success": True, "numTotalTests": 5, "numFailedTests": 0}), False),
        ("baseline: failing report is not ok", (0, {"success": False, "numTotalTests": 5, "numFailedTests": 1}), False),
        ("baseline: empty suite is not ok", (0, {"success": True, "numTotalTests": 0, "numFailedTests": 0}), False),
        ("baseline: missing report is not ok", (0, None), False),
    ]
    bad = [name for name, report, want in cases if classify(report) != want]
    bad += [name for name, args, want in base_cases if baseline_ok(*args) != want]
    for name, args, want in base_cases:
        print(f"selftest {'ok  ' if baseline_ok(*args) == want else 'FAIL'} {name}")
    for name, report, want in cases:
        print(f"selftest {'ok  ' if classify(report) == want else 'FAIL'} {name}")
    if bad:
        print("SELFTEST FAILED:", bad)
        sys.exit(1)


M = [
    # scoring
    ("scoring", "n >= 3 && sources >= 2 && direct >= 2", "sources >= 2 && direct >= 2"),
    ("scoring", "n >= 3 && sources >= 2 && direct >= 2", "n >= 3 && sources >= 2"),
    ("scoring", "n >= 3 && sources >= 2 && direct >= 2", "n >= 3 && direct >= 2"),
    ("scoring", "custom: { min: 0.05, max: 0.2 }", "custom: { min: 0.05, max: 1 }"),
    ("scoring", "customTotalMax: 0.3", "customTotalMax: 1"),
    ("scoring", "/^custom_[a-z0-9_]{1,32}$/", "/^.+$/"),
    ("scoring", "const byMax = rawNums.map((x) => x / max);", "const byMax = rawNums;"),
    ("scoring", 'if (typeof w !== "number" || !Number.isFinite(w) || w < 0)', 'if (typeof w !== "number")'),
    ("scoring", "if (cMin > cMax + EPS) return", "if (false) return"),
    ("scoring", "  assertWeightPolicy(weights);\n", ""),
    ("scoring", "if (w < BOUNDS[kind].min - EPS || w > BOUNDS[kind].max + EPS) {", "if (w > BOUNDS[kind].max + EPS) {"),
    ("scoring", "if (w < BOUNDS[kind].min - EPS || w > BOUNDS[kind].max + EPS) {", "if (w < BOUNDS[kind].min - EPS) {"),
    ("scoring", "if (customTotal > BOUNDS.customTotalMax + EPS)", "if (false)"),
    # evidence-date
    ("evidence-date", "else if (c.date.getTime() > now.getTime())", "else if (false)"),
    ("evidence-date", "c.date.getTime() > upper", "c.date.getTime() < 0"),
    ("evidence-date", "Math.min(...remaining", "Math.max(...remaining"),
    ("evidence-date", "if (excerptDates.some((d) => d === null)) return null;", "excerptDates = excerptDates.filter((d) => d !== null);"),
    ("evidence-date", 'export function validUntil(receiptDates: (Date | null)[], now: Date): Date | null {\n  assertValidDate(now, "now");', "export function validUntil(receiptDates: (Date | null)[], now: Date): Date | null {"),
    ("evidence-date", 'for (const d of excerptDates) if (d !== null) assertUsableEvidenceDate(d, now);', ""),
    # evaluation
    ("evaluation", 'return now < validUntil ? "valid" : "expired";', 'return "valid";'),
    ("evaluation", "e.candidateId === effective.candidateId &&", ""),
    ("evaluation", "Math.max(...complete.map((e) => e.requestGeneration))", "Math.min(...complete.map((e) => e.requestGeneration))"),
    ("evaluation", "if (tops.length !== 1) return null;", ""),
    ("evaluation", "if (complete.some((e) => !isGeneration(e.requestGeneration) || !isVersion(e.jobVersion))) return null;", ""),
    ("evaluation", 'assertVersion(effective.jobVersion, "job version");', ""),
    ("evaluation", '  assertVersion(started.jobVersion, "job version");\n  assertVersion(current.jobVersion, "job version");\n', ""),
    ("evaluation", 'if (current.tombstoned || started.deletionGeneration !== current.deletionGeneration) {\n    return "discard_deleted";\n  }\n', ""),
    ("evaluation", "a.modelConfig === b.modelConfig &&", "true &&"),
    ("evaluation", "a.inputSetHash === b.inputSetHash", "true"),
    ("evaluation", "started.deletionGeneration !== current.deletionGeneration", "false"),
    ("evaluation", "!current.eligibilityAllowed ||", "false ||"),
    ("evaluation", 'if (expiry === "invalid") throw new Error("invalid validUntil");', ""),
    ("evaluation", 'return expiry === "expired" ? "expired" : "publish";', 'return "publish";'),
    ("evaluation", "if (!isVersion(r.version)) {", "if (false) {"),
    # receipt-state
    ("receipt-state", "r.validation === null || !validationMatches(r, r.validation)", "false"),
    ("receipt-state", "v.claimHash === claimHash(r.claim) &&", ""),
    ("receipt-state", "v.receiptId === r.id &&", ""),
    ("receipt-state", "v.inputsHash === r.inputsHash", "true"),
    ("receipt-state", 'if (c.channel !== "ui") throw new Error("approval requires first-party UI");', ""),
    ("receipt-state", "c.receiptId !== r.id || ", ""),
    ("receipt-state", '    state: "suggested",\n    validation: null,\n  };', '    state: "suggested",\n    validation: r.validation,\n  };'),
    ("receipt-state", "    claim: change.claim,\n    viewHash: change.viewHash,\n    inputsHash: change.inputsHash,\n", "    ...change,\n"),
    ("versions", "return typeof n === \"number\" && Number.isSafeInteger(n) && n >= 1;", "return typeof n === \"number\" && Number.isInteger(n) && n >= 1;"),
    ("versions", "return typeof n === \"number\" && Number.isSafeInteger(n) && n >= 0;", "return typeof n === \"number\" && Number.isInteger(n) && n >= 0;"),
    ("versions", "if (!Number.isSafeInteger(next)) throw new Error(`${label} exhausted`);", ""),
    ("versions", "assertVersion(n, label);\n  const next", "const next"),
    ("receipt-state", 'assertVersion(r.version, "receipt version");\n  requireState(r, ["suggested"], "approve");', 'requireState(r, ["suggested"], "approve");'),
    # authz
    ("authz", 'if (candidate.blockedCompanyIds.includes(company.id)) return deny("candidate_blocked_company");', ""),
    ("authz", "eligibility.candidateId !== candidate.id || ", ""),
    ("authz", "!(req.now < eligibility.nextExpiry)", "false"),
    ("authz", "ap.version === a.version &&", ""),
    ("authz", "if ((a !== undefined && !isVersion(a.version)) || (ap !== undefined && !isVersion(ap.version))) {", "if (false) {"),
    ("authz", "(ap !== undefined && !isVersion(ap.version))", "false"),
    ("authz", "g.jobId === req.job.id &&", ""),
    ("authz", "q.used >= q.limit", "q.used > q.limit"),
    ("authz", 'if (eligibility.activity !== activity) return deny("compliance_decision_wrong_activity");', ""),
    # egress
    ("egress", '  "192.88.99.0/24", // deprecated 6to4 relay\n', ""),
    ("egress", '  "168.63.129.16/32", // Azure platform services (deployment-specific)\n', ""),
    ("egress", '  "2001::/23", // IETF protocol assignments (includes benchmarking 2001:2::/48)\n', ""),
    ("egress", '  "3fff::/20", // documentation\n', ""),
    ("egress", "if (v >> 125n !== 1n) return false;", "if (false) return false;"),
    ("egress", "if (v >> 32n === V6_MAPPED_PREFIX) {", "if (false) {"),
    ("egress", '.replace(/\\.$/, "")', ""),
    ("egress", "if (new Set(hashes).size > 1) return", "if (false) return"),
    # eligibility conflict detection: each compared field on its own
    ("eligibility", "    a.version === b.version &&\n", ""),
    ("eligibility", "    a.satisfied === b.satisfied &&\n", ""),
    ("eligibility", "    a.effectiveFrom.getTime() === b.effectiveFrom.getTime() &&\n", ""),
    ("eligibility", "a.effectiveFrom.getTime() === b.effectiveFrom.getTime() &&\n    (a.expiresAt?.getTime() ?? null) === (b.expiresAt?.getTime() ?? null)", "a.effectiveFrom.getTime() === b.effectiveFrom.getTime()"),
    # recency boundaries, one at a time
    ("evidence-date", "for (const months of [6, 12, 24])", "for (const months of [6, 24])"),
    ("evidence-date", "for (const months of [6, 12, 24])", "for (const months of [6, 12])"),
    ("evidence-date", "for (const months of [6, 12, 24])", "for (const months of [6])"),
    # receipt state guards: widen each allowed set by one state
    ("receipt-state", 'requireState(r, ["suggested"], "approve")', 'requireState(r, ["suggested", "approved"], "approve")'),
    ("receipt-state", 'requireState(r, ["suggested"], "approve")', 'requireState(r, ["suggested", "withdrawn"], "approve")'),
    ("receipt-state", 'requireState(r, ["suggested"], "approve")', 'requireState(r, ["suggested", "invalidated"], "approve")'),
    ("receipt-state", 'requireState(r, ["suggested"], "approve")', 'requireState(r, ["suggested", "rejected"], "approve")'),
    ("receipt-state", 'requireState(r, ["suggested"], "reject")', 'requireState(r, ["suggested", "approved"], "reject")'),
    ("receipt-state", 'requireState(r, ["approved"], "withdraw")', 'requireState(r, ["approved", "suggested"], "withdraw")'),
    ("receipt-state", 'requireState(r, ["suggested", "approved"], "invalidate")', 'requireState(r, ["suggested", "approved", "withdrawn"], "invalidate")'),
    ("receipt-state", 'requireState(r, ["suggested", "approved"], "invalidate")', 'requireState(r, ["approved"], "invalidate")'),
    ("receipt-state", 'requireState(r, ["suggested"], "validate")', 'requireState(r, ["suggested", "approved"], "validate")'),
    # multi-location triggers, input-set identity, weighted aggregation
    ("eligibility", "req.triggeredBy.some((t) => touchedVia.has(t))", "req.triggeredBy.every((t) => touchedVia.has(t))"),
    ("evaluation", "return `${r.id}@${r.version}`;", "return `x@${r.version}`;"),
    ("scoring", "acc += weights[id]! * s;", "acc += s / ids.length;"),
    ("scoring", "acc += weights[id]! * s;", "acc += weights[id]! * Math.max(2, s);"),
    # exact band transitions and the earliest-publication bound
    ("evidence-date", "now < addMonthsUTC(date, 6)", "now <= addMonthsUTC(date, 6)"),
    ("evidence-date", "now < addMonthsUTC(date, 12)", "now <= addMonthsUTC(date, 12)"),
    ("evidence-date", "now < addMonthsUTC(date, 24)", "now <= addMonthsUTC(date, 24)"),
    ("evidence-date", "Math.min(...pubTimes)", "Math.max(...pubTimes)"),
    ("evidence-date", 'c.kind !== "publication" && upper !== undefined', 'c.kind === "self_reported" && upper !== undefined'),
    ("evidence-date", 'c.kind !== "publication" && upper !== undefined', 'c.kind === "source_work" && upper !== undefined'),
    # URL protections, each on its own
    ("egress", "if (u.username || u.password)", "if (u.username)"),
    ("egress", "if (u.username || u.password)", "if (u.password)"),
    ("egress", "for (const h of [pathHash, ...queryHashes])", "for (const h of [...queryHashes])"),
    ("egress", "for (const h of [pathHash, ...queryHashes])", "for (const h of [pathHash])"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(localhost|internal|localdomain|home|lan)"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(localhost|local|internal|home|lan)"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(localhost|local|internal|localdomain|lan)"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(localhost|local|internal|localdomain|home)"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(local|internal|localdomain|home|lan)"),
    # a denial must really deny; normalization must not distort valid weights
    ("eligibility", "allowed: false,\n    reasons: [...new Set(reasons)]", "allowed: true,\n    reasons: [...new Set(reasons)]"),
    ("eligibility", "return { ...base, allowed: true, reasons: [], rulesVersion, nextExpiry };", "return { ...base, allowed: false, reasons: [], rulesVersion, nextExpiry };"),
    ("scoring", "const scaled = byMax.map((x) => x / total);", "const scaled = byMax.map((x) => (x * x) / sum(byMax.map((y) => y * y)));"),
    # time of day, publication equality, identifier character sets
    ("evidence-date", "const r = new Date(date.getTime());", "const r = new Date(date.getTime()); r.setUTCHours(0, 0, 0, 0);"),
    ("evidence-date", "const r = new Date(date.getTime());", "const r = new Date(date.getTime()); r.setUTCMilliseconds(0);"),
    ("evidence-date", "c.date.getTime() > upper", "c.date.getTime() >= upper"),
    ("egress", "const YT_ID = /^[A-Za-z0-9_-]{11}$/;", "const YT_ID = /^.{11}$/;"),
    ("egress", "!/^\\d+$/.test(id)", "!/^\\d+/.test(id)"),
    # custom-cap redistribution, 30% custom total, evaluation scoping, fingerprints, boundary equalities
    ("scoring", "customIdx.forEach((i, k) => (w[i] = cw[k]!));", "customIdx.forEach((i, k) => (w[i] = cw[cw.length - 1 - k]!));"),
    ("scoring", "coreIdx.forEach((i, k) => (w[i] = kw[k]!));", "coreIdx.forEach((i, k) => (w[i] = kw[kw.length - 1 - k]!));"),
    ("scoring", "customTotalMax: 0.3", "customTotalMax: 0.2"),
    ("evaluation", "e.jobId === effective.jobId &&\n      ", ""),
    ("evaluation", "e.jobVersion === effective.jobVersion,", "true,"),
    ("eligibility", "applied.push([key, rules.version]);", "applied.push([\"\", rules.version]);"),
    ("eligibility", "applied.push([key, rules.version]);", "if (key !== \"US\") applied.push([key, rules.version]);"),
    ("eligibility", "ev.revision < 0", "ev.revision <= 0"),
    ("evidence-date", "c.date.getTime() > now.getTime()", "c.date.getTime() >= now.getTime()"),
    ("authz", 'if (actor.role === "viewer")', 'if (actor.role !== "recruiter")'),
    ("egress", '(segs[0] === "video" ? segs.slice(1) : [])', "segs.slice(1)"),
    ("egress", 'new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"])', 'new Set(["vimeo.com", "player.vimeo.com"])'),
    ("egress", "const YT_ID = /^[A-Za-z0-9_-]{11}$/;", "const YT_ID = /^[A-Za-z0-9]{11}$/;"),
    ("egress", "let s = input.toLowerCase();", "let s = input;"),
    # public entry point
    ("index", 'export * from "./versions";\n', ""),
    # eligibility
    ("eligibility", 'new Map([["US", new Set<LocationLabel>(ALL_LABELS)]])', "new Map()"),
    ("eligibility", "ev.expiresAt <= input.now", "ev.expiresAt < input.now"),
    ("eligibility", "if (ev.version !== req.version)", "if (false)"),
    ("eligibility", "ev.effectiveFrom > input.now", "false"),
    ("eligibility", "return ev.candidateId === input.candidateId && ev.jobId === input.jobId;", "return ev.jobId === input.jobId;"),
    ("eligibility", "return ev.candidateId === input.candidateId && ev.jobId === input.jobId;", "return ev.candidateId === input.candidateId;"),
    ("eligibility", "return ev.candidateId === null && ev.jobId === null;", "return ev.candidateId === null;"),
    ("eligibility", "return ev.candidateId === null && ev.jobId === null;", "return ev.jobId === null;"),
    ("eligibility", "return ev.candidateId === input.candidateId && ev.jobId === null;", "return ev.candidateId === input.candidateId;"),
    ("eligibility", "return ev.candidateId === input.candidateId && ev.jobId === null;", "return ev.jobId === null;"),
    ("eligibility", "return ev.jobId === input.jobId && ev.candidateId === null;", "return ev.jobId === input.jobId;"),
    ("eligibility", "return ev.jobId === input.jobId && ev.candidateId === null;", "return ev.candidateId === null;"),
    ("eligibility", "Math.min(...expiries.map", "Math.max(...expiries.map"),
    ("eligibility", "const top = Math.max(...matching.map((ev) => ev.revision));", "const top = Math.min(...matching.map((ev) => ev.revision));"),
    ("eligibility", "if (authoritative.some((ev) => !sameRecord(ev, authoritative[0]!))) {", "if (false) {"),
    ("eligibility", "if (!has(applic.reviewedStates, p.state)) {", "if (false) {"),
    ("eligibility", "if (known.length > 0) reasons.push", "if (false) reasons.push"),
    ("eligibility", "if (req.triggeredBy && !req.triggeredBy.some((t) => touchedVia.has(t))) continue;", ""),
    ("eligibility", "if (req.activities && !req.activities.includes(input.activity)) continue;", ""),
    ("eligibility", "if (matching.some((ev) => !Number.isSafeInteger(ev.revision) || ev.revision < 0)) {", "if (false) {"),
    ("eligibility", "if (matching.some((ev) => !validDate(ev.effectiveFrom)", "if (false && matching.some((ev) => !validDate(ev.effectiveFrom)"),
    # evidence set: cap, sufficiency, source groups, highlights (spec 4b)
    ("evidence-set", "export const MAX_APPROVED_RECEIPTS = 12;", "export const MAX_APPROVED_RECEIPTS = 13;"),
    ("evidence-set", "if (distinct.size !== approvedIds.length) return", "if (false) return"),
    ("evidence-set", 'if (distinct.size > MAX_APPROVED_RECEIPTS) return { ok: false, reason: "cap_reached" };\n', ""),
    ("evidence-set", "if (distinct.has(receiptId)) return { ok: true };", ""),
    ("evidence-set", "return distinct.size < MAX_APPROVED_RECEIPTS ? { ok: true }", "return distinct.size <= MAX_APPROVED_RECEIPTS ? { ok: true }"),
    ("evidence-set", "!Number.isInteger(min) || ", ""),
    ("evidence-set", "min < MIN_RECEIPTS_BOUNDS.min || ", ""),
    ("evidence-set", " || min > MIN_RECEIPTS_BOUNDS.max", ""),
    ("evidence-set", "if (!Number.isSafeInteger(usableReceipts) || usableReceipts < 0) {", "if (usableReceipts < 0) {"),
    ("evidence-set", "if (!Number.isSafeInteger(usableReceipts) || usableReceipts < 0) {", "if (!Number.isSafeInteger(usableReceipts)) {"),
    ("evidence-set", 'return usableReceipts >= minReceipts ? "enough"', 'return usableReceipts > minReceipts ? "enough"'),
    ("evidence-set", "  assertMinReceipts(minReceipts);\n  const enough: T[] = [];", "  const enough: T[] = [];"),
    ("evidence-set", "const list = bySource.get(item.sourceId);", "const list = bySource.get(item.sourceId + item.sourceId);"),
    ("evidence-set", "if (seen.has(item.receiptId)) throw", "if (false) throw"),
    ("evidence-set", "Number.isNaN(item.evidenceDate.getTime())", "false"),
    ("evidence-set", "if (times.length >= 2)", "if (times.length >= 1)"),
    ("evidence-set", "if (times.length >= 2)", "if (times.length > 2)"),
    ("evidence-set", "Math.max(...times)", "Math.min(...times)"),
    ("evidence-set", "if (item.setsScoreFor.length > 0)", "if (false)"),
    ("evidence-set", "if (item.weakensScoreFor.length > 0)", "if (false)"),
    ("evidence-set", "item.evidenceDate.getTime() === newest", "item.evidenceDate.getTime() <= newest"),
    ("evidence-set", 'const REASON_ORDER: readonly HighlightReason[] = ["set_score", "weakens_score", "newest"];', 'const REASON_ORDER: readonly HighlightReason[] = ["newest", "weakens_score", "set_score"];'),
    ("evidence-set", "if (reasons.size > 0) out.set", "out.set"),
    ("evidence-set", "for (const group of groupBySource(items)) {", 'for (const group of [{ sourceId: "all", items: [...items] }]) {'),
    # summary vetting
    ("evidence-summary", 'else if (!Array.isArray(line.citations) || line.citations.length === 0) drop(line, "no_citation");', 'else if (false) drop(line, "no_citation");'),
    ("evidence-summary", "line.citations.some((id) => !approved.has(id))", "line.citations.every((id) => !approved.has(id))"),
    ("evidence-summary", "else if (hidden.some((re) => re.test(text)))", "else if (false)"),
    ("evidence-summary", "else if (RECOMMENDATION.some((re) => re.test(text)))", "else if (false)"),
    ("evidence-summary", "else if (PROTECTED.some((re) => re.test(text)))", "else if (false)"),
    ("evidence-summary", '.replace(INVISIBLE, "")', ""),
    ("evidence-summary", '.normalize("NFKD")', ""),
    ("evidence-summary", ".toLowerCase()", ""),
    ("evidence-summary", r"(?<![\\p{L}\\p{N}])${escapeRegExp(n)}", "${escapeRegExp(n)}"),
    ("evidence-summary", r"${escapeRegExp(n)}(?![\\p{L}\\p{N}])", "${escapeRegExp(n)}"),
    ("evidence-summary", r'return s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");', "return s;"),
    ("evidence-summary", 'if (n === "") throw new Error("hidden terms must be non-empty strings");', ""),
    ("evidence-summary", 'if (text === "") drop(line, "empty");', 'if (false) drop(line, "empty");'),
    ("evidence-summary", r"  /\brecommend(?:s|ed|ing|ation|ations)?\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:hire|hires|hired|hiring)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\breject(?:s|ed|ing|ion|ions)?\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:un)?qualified\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:best|top|strong|weak|ideal|perfect|poor|good|bad|great)\s+(?:candidate|fit|match|hire|applicant)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\bworth\s+(?:your|the|a)\s+time\b/u," + "\n", ""),
    ("evidence-summary", r"  /\bshort-?list(?:s|ed|ing)?\b/u," + "\n", ""),
    ("evidence-summary", r"  /\bshould\s+(?:be\s+)?(?:contact|contacted|interview|interviewed|hire|hired|advance|advanced|pass|passed)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:gender|sex|sexual|orientation|transgender|male|female|woman|women)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:race|racial|ethnic|ethnicity|nationality|citizenship|immigrant|immigration)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\bnational origin\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:religion|religious|disabled|disability|pregnant|pregnancy|married|marital|veteran)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:age|aged|young|younger|youth|elderly)\b/u," + "\n", ""),
    # invisible-character stripping, one character at a time; counter-evidence coverage
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\u00ad\u200b-\u200f\u2060\ufeff]/gu;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\u200b-\u200f]/gu;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\u2060-\u2064]/gu;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\ufe00-\ufe0f]/gu;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\u00ad\u034f]/gu;"),
    ("evidence-summary", "if (!approved.has(id)) throw new Error(`counter-evidence receipt ${id} is not approved`);", ""),
    ("evidence-summary", 'result.kept.filter((l) => l.section === "does_not_show")', 'lines.filter((l) => l.section === "does_not_show")'),
    ("evidence-summary", 'result.kept.filter((l) => l.section === "does_not_show")', "result.kept"),
    ("evidence-summary", 'else if (line.section !== "shows" && line.section !== "does_not_show") drop(line, "invalid_section");', ""),
    ("evidence-summary", "required.filter((id) => !covered.has(id))", "[]"),
    ("evidence-summary", "[...new Set(ctx.counterEvidenceReceiptIds ?? [])]", "[...(ctx.counterEvidenceReceiptIds ?? [])]"),
    ("evidence-summary", "result.complete = result.uncoveredCounterEvidence.length === 0;", "result.complete = true;"),
    # neutral order: no scores, deterministic, depends on the seed and every id
    ("evidence-set", 'if (typeof seed !== "string" || seed === "") throw new Error("a session seed is required");', ""),
    ("evidence-set", 'if (new Set(candidateIds).size !== candidateIds.length) throw new Error("duplicate candidate ids");', ""),
    ("evidence-set", 'createHash("sha256").update(JSON.stringify([seed, id])).digest("hex")', 'createHash("sha256").update(JSON.stringify([id])).digest("hex")'),
    ("evidence-set", 'createHash("sha256").update(JSON.stringify([seed, id])).digest("hex")', 'createHash("sha256").update(JSON.stringify([seed])).digest("hex")'),
    ("evidence-set", 'createHash("sha256").update(JSON.stringify([seed, id])).digest("hex")', "String(Math.random())"),
    ("evidence-set", "    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))\n", "    .sort((a, b) => (a.id < b.id ? -1 : 1))\n"),
    # public entry point
    ("index", 'export * from "./evidence-set";\n', ""),
    ("index", 'export * from "./evidence-summary";\n', ""),
]

def run_tests():
    """Run Vitest with a structured report. Returns (exit code, parsed report); (None, None) on timeout/no report."""
    fd, out = tempfile.mkstemp(suffix=".json")
    os.close(fd)
    try:
        proc = subprocess.run(
            ["npx", "vitest", "run", "--reporter=json", f"--outputFile={out}"],
            capture_output=True, text=True, timeout=180,
        )
        return proc.returncode, json.loads(pathlib.Path(out).read_text())
    except (subprocess.TimeoutExpired, ValueError, OSError):
        return None, None
    finally:
        pathlib.Path(out).unlink(missing_ok=True)


def main():
    selftest()
    rc, report = run_tests()
    if not baseline_ok(rc, report):
        print("BASELINE FAILED: the unmodified suite does not pass; refusing to run the sweep.")
        return 1
    print("baseline ok: unmodified suite passes")
    survivors = []
    for i, (mod, old, new) in enumerate(M, 1):
        path = pathlib.Path(f"src/{mod}.ts")
        original = path.read_text()
        if old not in original:
            print(f"{i:3} PATTERN NOT FOUND {mod}: {old[:60]!r}")
            survivors.append((i, mod, "pattern-not-found"))
            continue
        path.write_text(original.replace(old, new, 1))
        try:
            verdict = classify(run_tests()[1])
        finally:
            path.write_text(original)
        label = {"killed": "killed   ", "survived": "SURVIVED ", "errored": "ERRORED  "}[verdict]
        print(f"{i:3} {label} {mod}: {old[:60]!r}")
        if verdict != "killed":
            survivors.append((i, mod, verdict))
    print("\nSURVIVORS:", survivors if survivors else "none")
    return 1 if survivors else 0


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        selftest()
        sys.exit(0)
    sys.exit(main())
```

- [ ] **Step 5: Wire the sweep into the root scripts and CI**

The sweep script now exists, so the script and its CI step are added together (CI never references a missing file):

```bash
npm pkg set scripts.mutate="cd packages/core && python3 scripts/mutate.py"
python3 - <<'PY'
import pathlib
p = pathlib.Path(".github/workflows/ci.yml")
s = p.read_text()
assert "      - run: npm test\n" in s
p.write_text(s.replace("      - run: npm test\n", "      - run: npm test\n      - run: npm run mutate\n", 1))
PY
grep -n "mutate" package.json .github/workflows/ci.yml
```
Expected: `package.json` shows the `mutate` script and `ci.yml` shows `- run: npm run mutate` directly after `npm test`.

- [ ] **Step 6: Run everything**

Run:
```bash
npm run typecheck && npm test && bash scripts/check-deps.sh && npm run mutate
```
Expected: typecheck silent; `Test Files  13 passed (13)`, `Tests  480 passed | 1 skipped (481)`; `found 0 vulnerabilities`; the sweep prints twelve `selftest ok` lines for its classifier and baseline check, `baseline ok: unmodified suite passes`, then `killed` for all 214 mutations, `SURVIVORS: none`, and exits 0. The `&&` chain stops at the first failure, so a failing earlier step can never be followed by a green-looking sweep. The sweep itself refuses to run (`BASELINE FAILED`, exit 1) if the unmodified suite does not pass. Any `SURVIVED`, `ERRORED` (a crash, import error, timeout or missing report with no failed assertion proves nothing) or `PATTERN NOT FOUND` line is a defect: add the missing test (or update the pattern if the code legitimately changed) before continuing. The sweep also runs in CI.

- [ ] **Step 7: Commit**

```bash
git add package.json .github/workflows/ci.yml packages/core/src/index.ts packages/core/test/public-api.test.ts packages/core/scripts/mutate.py
git commit -m "feat(core): public API barrel and mutation sweep gate"
```

- [ ] **Step 8: Whole-slice Codex review (loop until clean)**

Run: `scripts/codex-review.sh "whole packages/core slice: cross-module consistency with spec sections 4, 6.5, 6.6, 7, 8.1a, 10, 11.3; any rule that tests would not catch if removed; tests that derive expectations from the code under test" "$(git rev-list --max-parents=0 HEAD)"`
Expected: exit 0. Fix, commit, rerun until it is. Record any finding you disagree with, and why, in `docs/compliance/engineering-notes.md`.

- [ ] **Step 9: Tag**

```bash
git tag plan-1-core-complete
```

---

## Spec coverage and roadmap

Plan 1 implements the rules below. Everything else is deliberately deferred to later plans because it depends on the step-0 gates (counsel answers, video spike) or on framework choices that must be verified against current docs first.

| Spec section | Covered by |
|---|---|
| 2 phased launch, 8.1a runtime gate, federal baseline, nexus, waiting periods | Task 6 (rules); Plan 2 wires data and operator tooling |
| 4 Receipt states, versions, validation, approval | Task 5 |
| 4 evidence dates, support modes | Task 3 |
| 4 evaluation validity, request generation, deletion discard; safe-integer versions | Task 4 |
| 4a allowlisted video URLs, Vimeo hashes | Task 8; Task A2 decides ingestion |
| 6.5 reveal eligibility, independent quotas, idempotent retry | Task 7 |
| 6.6 read matrix, per-artifact approval, candidate self-access | Task 7 |
| 7.2 scoring contract, dimension set, bounds | Tasks 2, 3 |
| 10 first-party-only approval | Task 5 (the adapter must derive `channel` server-side; Plan 7) |
| 11.3 egress rules (validation, pinning) | Task 8; Plan 2 builds the egress service |
| 11.5 dependency hygiene, 11.1 review loop | Task 1, every task's review step, Task 10 sweep |
| 1a evidence, never people; 4b cap, sufficiency, source groups, highlights; 7.2 sources count once | Tasks 2 and 9 (rules); Plan 3 enforces the cap in the approval transaction; Plans 4 and 5 use grouping and highlights |
| 7.6 evidence summaries | Task 9 (`vetSummary`); Plan 5 builds generation and the independent support check |
| 8.1, 8.1a counsel, register, ongoing duty, activation | Task A1 |

**Known boundaries (by design):** the library cannot prove who called it. The trusted adapters in later plans must (a) derive `ApprovalConfirmation.channel` from the authenticated session type, (b) load `ArtifactApproval`, `Grant`, quota counters and `PrerequisiteEvidence` from storage, never from request input, (c) compute `EligibilityDecision` fresh for each protected operation, (d) supply `PrerequisiteEvidence` with monotonic `revision` numbers so a revocation is always the latest record, and (e) create versions only through `nextVersion`, and (f) call `checkApprovalCapacity` in the approval transaction, use `groupBySufficiency` only to group and never to hide anyone, and run `vetSummary` on every generated summary after the independent support check, passing the receipts that weaken a score as `counterEvidenceReceiptIds` and regenerating or withholding any summary that is not `complete`. Each of those is a required acceptance test in the plan that builds the adapter.

**Roadmap (each gets its own plan once its prerequisites clear):**
- **Plan 2: App skeleton and data layer.** Next.js app (read the installed docs first), Convex schema, Clerk with LinkedIn sign-in, operator tooling for company review, deletion ledger and tombstones, egress service. Requires: counsel answers to A1 questions 1, 2, 5, 7 and the A2 decision.
- **Plan 3: Candidate side.** Onboarding consent (versioned), profile, sources, excerpts, receipts with redacted preview and approval UI, the 12-receipt cap, source grouping, blocking, export and deletion.
- **Plan 4: Recruiter side.** Companies, domain verification and review, jobs, clarity check (must-fix wording blocks publishing), weighting profile with justification validation, the evidence lists, summaries view and decision record.
- **Plan 5: Truth layer.** Extraction, scoring, per-receipt and per-candidate summaries with the independent support check and `vetSummary`, injection corpus and paired tests, caching and recency re-evaluation.
- **Plan 6: Reveal and notifications.** Interested transaction, RevealGrant, AccessLog, outbox, quotas and abuse detection.
- **Plan 7: MCP servers.** Candidate and recruiter surfaces, reveal approval protocol, untrusted-content labelling.
- **Plan 8: Hardening and launch.** Adverse-impact testing, full security pass, per-jurisdiction activation checklists, counsel sign-off per jurisdiction.

## Self-review

- **Spec coverage:** see the table above; every rule in Plan 1's scope maps to a task, and each deferred section maps to a roadmap plan.
- **Placeholder scan:** no TBD, TODO or "add validation" steps. The register's blank "Applies?" cells are counsel's to fill by design, and the spike's results table is filled by running the spike.
- **Type consistency:** the code in Tasks 2 to 10 was run exactly as written (13 test files, 480 tests plus 1 CI-only, strict typecheck, 0 audit findings, 214 of 214 mutations caught by real assertion failures) before being embedded. Names used across tasks (`EligibilityDecision`, `Activity`, `EvaluationRecord.validUntil`, `ArtifactApproval`) match their definitions.
