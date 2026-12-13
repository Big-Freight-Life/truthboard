# Security policy

Truthboard is early-stage, open-source software. It is not ready for production or real candidate data, and the
project runs no hosted service: each copy is operated, and secured, by whoever runs it.

## Reporting a vulnerability in the Truthboard code

Please report it privately, not in a public issue:

- **Preferred:** GitHub's private vulnerability reporting: the **Security** tab of this repository → **Report a vulnerability**.
- **Or email:** hello@bfl.design

Include what you found, how to reproduce it, and its impact. We'll acknowledge your report, keep you updated while we
fix it, and credit you if you'd like once a fix is released.

## Reporting a problem with a running copy

If the problem is with a site that runs Truthboard (its data, accounts or configuration), contact that site's
operator. The Truthboard project has no access to any copy's data.

## Scope notes

- The stand-in identity provider (`convex/identity/`) is for development and tests only, and refuses to run beside a
  production Clerk issuer.
- Never include real candidate data, API keys or personal information in a report or issue.
