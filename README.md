<p align="center">
  <img src="docs/assets/banner.png" alt="Truthboard: read the work first, meet the person second." width="100%">
</p>

<p align="center">
  <strong>Open-source, evidence-first hiring.</strong><br>
  Candidates show work they've done. Employers read it against the job before they see who did it. People make every decision.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache%202.0-0F3B31"></a>
  <a href="https://github.com/Big-Freight-Life/truthboard/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Big-Freight-Life/truthboard/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Status: early stage" src="https://img.shields.io/badge/status-early%20stage-B8860B">
  <a href="SECURITY.md"><img alt="Security policy" src="https://img.shields.io/badge/security-policy-1F6B57"></a>
</p>

<p align="center">
  <a href="https://big-freight-life.github.io/truthboard/"><strong>Try the live demo →</strong></a>
  &nbsp;·&nbsp; <a href="#how-it-works">How it works</a>
  &nbsp;·&nbsp; <a href="#run-it-locally">Run it locally</a>
  &nbsp;·&nbsp; <a href="docs/">Docs</a>
</p>

<br>

<p align="center">
  <img src="docs/assets/recruiter-review.png" alt="A recruiter reads masked evidence for Candidate #4821 against the job's requirements." width="92%">
</p>

> [!NOTE]
> **Early stage.** The design prototype is complete and still being improved. The real app (Next.js + Convex) is
> being built from it, slice by slice. **Not ready for production or real candidate data.**

## Why Truthboard

Resumes stopped telling employers much: everyone lists the same tools, and keyword filters reward wording, not work.
Truthboard starts from the work itself.

- **Evidence, not claims.** Candidates link work they've done, and approve every excerpt before anyone sees it.
- **Masked until Interested.** Recruiters read the evidence against each requirement without knowing who wrote it.
- **People decide.** No overall score, no ranking, no automatic rejection. AI may rate evidence per requirement, only
  where the rules allow it, and it judges the content, never the person.

## How it works

| | Candidate | Employer |
|:-:|---|---|
| **1** | Links work: repos, write-ups, videos, documents | Publishes a job with clear requirements |
| **2** | Approves the excerpts that may be shared | Reads masked evidence, requirement by requirement |
| **3** | Sees who looked, when, and exactly what they saw | Chooses Interested to reveal the person, then decides |

<p align="center">
  <img src="docs/assets/candidate-evidence.png" alt="A candidate's evidence page: each excerpt is approved before it's shared." width="92%">
</p>

## What's here

| Part | State | Where |
|---|---|---|
| Design prototype: every screen and flow for candidates, recruiters, hiring managers and operators | Complete, being refined | [`prototype/`](prototype/) · [live demo](https://big-freight-life.github.io/truthboard/) |
| Product spec, design system and build plan | Current | [`docs/`](docs/) |
| App: public pages and operator console | Started | [`apps/web/`](apps/web/), [`convex/`](convex/) |
| App: candidate workspace, sign-in, AI judgment, everything else | Not built yet | [Build plan](docs/codex-build-plan.md) |

## Run it locally

**The prototype** is plain HTML and JavaScript, with no build step:

```sh
python3 prototype/serve.py
```

Open http://127.0.0.1:8765/ and use the switcher at the top to view it as a candidate, recruiter, hiring manager or
operator. Demo data stays in your browser.

**The app** uses the Node and npm versions pinned in `.nvmrc` and `package.json`:

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run e2e
```

<details>
<summary><strong>Repository layout</strong></summary>

| Path | What it is |
|---|---|
| `prototype/` | The approved design reference. Not production code. |
| `apps/web/` | Next.js App Router frontend |
| `convex/` | Backend: schema, queries, mutations, actions |
| `packages/` | Framework-free rules (`core`), outbound requests (`egress`), AI judgment client (`judgment`), document parsing (`documents`) |
| `docs/` | Spec, design system, build plan and handoff |
| `scripts/` | Repository checks and the merge gate |

Contributors read [`AGENTS.md`](AGENTS.md) and [`docs/agent-handoff.md`](docs/agent-handoff.md) first.

</details>

## Open source, operated by you

Truthboard is software you run yourself. There is no hosted service, pricing or billing, and the project stores no
data: whoever runs a copy operates it and is responsible for it, including the hiring and privacy laws that apply. A
daily limit of 100 reveals per company stays in place as an abuse control.

## Security

Please report vulnerabilities privately. See [SECURITY.md](SECURITY.md).

## Contributing

Not open to outside contributions yet. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Apache License 2.0; see [LICENSE](LICENSE). "Truthboard"™ and the logo are trademarks of Big Freight Life LLC and
aren't covered by the code license; see [TRADEMARKS.md](TRADEMARKS.md). See also [NOTICE](NOTICE).
