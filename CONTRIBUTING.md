# Contributing

Thanks for helping. Truthboard is licensed under the Apache License 2.0. By contributing, you agree that your
contribution is licensed under the same license.

## Sign-off (Developer Certificate of Origin)

Every commit must be signed off, certifying the Developer Certificate of Origin (https://developercertificate.org):
that you wrote the change or otherwise have the right to submit it under the project's license.

    git commit -s -m "your message"

This adds a line like `Signed-off-by: Your Name <you@example.com>`.

## Ground rules

- Read `AGENTS.md` and `docs/` first. Product rules (no ranking, no automatic rejection, identity masked until
  Interested, people decide) are not up for change in a pull request without a design discussion.
- Never commit secrets or live keys. Use `.env.local` (git-ignored).
- Don't copy code from projects under incompatible licenses (for example GPL code such as Frappe HR).
- The name and logo are covered by `TRADEMARKS.md`, not the code license.
