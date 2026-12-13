# Truthboard

Truthboard is a U.S.-only evidence review layer for hiring. Candidates approve masked work evidence; recruiters review evidence against job requirements; people make every hiring decision.

## Development

Use Node and npm versions pinned by `.nvmrc` and `package.json`.

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run e2e
```

Truthboard is open-source software only. There is no hosted service, pricing, plan, billing or free pilot, and the
project stores no data; whoever runs a copy operates it. A daily safety limit of 100 reveals per company remains as
an abuse control.

The current Next.js app is a minimal skeleton. `prototype/` is the approved design reference; it is not production application code. Read `AGENTS.md`, `docs/codex-handoff.md`, and `docs/codex-build-plan.md` before contributing.

## License

Truthboard is open source under the [Apache License 2.0](LICENSE). "Truthboard"™ and the logo are trademarks and
aren't covered by the code license; see [TRADEMARKS.md](TRADEMARKS.md). Contributions are accepted under the same
license with a DCO sign-off; see [CONTRIBUTING.md](CONTRIBUTING.md). Whoever operates an instance is responsible for
complying with the hiring and privacy laws that apply to them (see [NOTICE](NOTICE)).
