# Truthboard

Truthboard is a U.S.-only evidence review layer for hiring. Candidates approve masked work evidence; recruiters review evidence against job requirements; people make every hiring decision.

> **Status: early stage.** The design prototype is complete and still being improved. The real app (Next.js +
> Convex) is being built from it, slice by slice. **Not ready for production or real candidate data.**

## What's here

| Part | State | Where |
|---|---|---|
| Design prototype: every screen and flow for candidates, recruiters, hiring managers and operators | Complete, being refined | [`prototype/`](prototype/) |
| Product spec and build plan | Current | [`docs/`](docs/) |
| App: public pages and operator console | Started | [`apps/web/`](apps/web/), [`convex/`](convex/) |
| App: candidate workspace, sign-in, AI judgment, everything else | Not built yet | See the [build plan](docs/codex-build-plan.md) |

### Try the prototype

**Live demo:** https://big-freight-life.github.io/truthboard/ (sample data, kept in your browser; nothing is collected).

Or run it locally. It's plain HTML and JavaScript with no build step:

```sh
python3 prototype/serve.py
```

Then open http://127.0.0.1:8765/. Use the switcher at the top to view it as a candidate, recruiter, hiring manager or
operator. Data is demo data kept in your browser.

## What Truthboard does

- Candidates link work they've done; they approve every excerpt before anyone sees it.
- Recruiters read that evidence against each job requirement, with the candidate's identity masked until they choose
  Interested.
- AI may rate evidence per requirement, only where rules allow it, and it judges the content, never the person. There's
  no overall score, no ranking and no automatic rejection: a person makes every decision.

## Development

Use Node and npm versions pinned by `.nvmrc` and `package.json`.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run e2e
```

Truthboard is open-source software only. There is no hosted service, pricing, plan, billing or pilot, and the
project stores no data; whoever runs a copy operates it and is responsible for it. A daily safety limit of 100 reveals per company remains as
an abuse control.

The current Next.js app is an early skeleton. `prototype/` is the approved design reference; it is not production application code. Read `AGENTS.md`, `docs/codex-handoff.md`, and `docs/codex-build-plan.md` before contributing.

## Security

Report vulnerabilities privately; see [SECURITY.md](SECURITY.md).

## Contributing

Not open to outside contributions yet; see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

Truthboard is open source under the [Apache License 2.0](LICENSE). "Truthboard"™ and the logo are trademarks and
aren't covered by the code license; see [TRADEMARKS.md](TRADEMARKS.md). Contributions are accepted under the same
license with a DCO sign-off; see [CONTRIBUTING.md](CONTRIBUTING.md). Whoever operates an instance is responsible for
complying with the hiring and privacy laws that apply to them (see [NOTICE](NOTICE)).
