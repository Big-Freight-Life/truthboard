# convex/employer

The recruiter-facing functions of J1 (company, team and domain verification). Nothing here reads or writes a protected
table: every function authorizes through `convex/authz` (`requireCompanySetup`, `requireCompanyAdmin`) and passes the
capability to the reader or writer in `convex/authz/companies.ts`. The only id that comes from the browser is the
company an Admin acts on, which `authorize` checks against their membership.

- `company.ts`: the company page's query (`home`: setup, Admin or member state, or a bare `forbidden`), its mutations,
  and `formOptions` (core's industry, size and state lists, so the page keeps no copy).
- `domainCheck.ts` (Node action): "Check now". It begins the check inside authz, looks for the token through
  `packages/egress` only (DNS TXT at `_truthboard.<domain>`, then the well-known file over HTTPS), and records a success
  through the internal step that re-checks the domain and token. A click alone never verifies a domain.
- `domainCheckLogic.ts`: the pure order of those two checks, with injected lookups for tests. `WELL_KNOWN_FETCH` pins how
  the file is fetched: no redirects (a redirect could send the check to a host the claimant controls), at most 4 KB, 5 s.
- `settings.ts` (E1): company settings for Admins (`home`, `rolesMatrix`, `audit`, `saveApprovals`, `saveTemplate`,
  `resetTemplate`, `saveDefaults`). Each authorizes with `requireCompanyAdmin` and passes the capability to
  `convex/authz/companySettings.ts`; the page's tabs are display only.
- `requests.ts` (Q1): job requests (`home`, `get`, `create`, `save`, `submit`, `withdraw`, `startAgain`, `approve`,
  `decide`, `formOptions`). Each authorizes through `requireCompanyRequests` or `requireRequest` (the request's own company,
  never one from the browser) and passes the capability to `convex/authz/jobRequests.ts`. `approve` also takes an
  `employer.jobs` `draft` capability for the same company, so the draft job is created through J2's writer.
- `invites.ts` (I1): a job's invite for its team (`home`, `ensure`, `addSource`, `removeSource`, `emailInvites`, and the
  member's own `referral`, `getReferral`, `setReferrerName`). Each authorizes with `requireInviteTallies` (view `job` or
  `ownReferral`) and passes the capability to `convex/authz/invites.ts`. `origin` is the page's own origin, used only in
  the links the server composes (TODO(EM1): the configured site origin once email sending exists).
