# Gap analysis: pages, legal, settings (2026-12-13)

Compared against Frappe HR / Frappe framework (concepts only, GPL-3.0, no code), standard legal and trust pages for a
US hiring SaaS that uses AI, and standard SaaS account settings. Product analysis, not legal advice; every legal item
needs counsel (spec 8.1a). Owner decision: build Must and Should items now; "Later" items at the end.

## Must before launch
- Voluntary demographic self-ID (optional, separate, never shown to employers) — feeds the bias audit.
- California notice at collection (candidate and employer-user versions); "limit use of sensitive PI" position.
- California ADMT pre-use notice and opt-out/appeal wording (before CA ratings are switched on).
- Data-request intake and tracker with statutory due dates (access, delete, correct; authorized agents; non-users).
- Separate employer terms (MSA) and Data Processing Addendum; public subprocessors list with change notice.
- Cookie/tracking notice and Global Privacy Control handling.
- Copyright/content takedown page with a registered DMCA agent.
- Accessibility statement (WCAG 2.1 AA target) and feedback route.
- Public data retention policy.
- Vulnerability disclosure policy and `/.well-known/security.txt`.
- Per-jurisdiction AI pages (NYC LL 144 audit summary; Illinois HB 3773 notice; Colorado status tracked).
- Employer user account page (profile, sign-in methods, passkeys, 2FA, sessions).
- Company data export.

## Should
- Acceptable use policy; security and trust page; status page; EEO statement.
- Admin security policy (require 2FA, session length, verified-domain sign-in).
- Notification preferences for employer users; wider candidate notification settings.
- Email sender name and reply-to; company branding (logo, accent) on invites and emails, never on masked evidence.
- Integrations page (with the first ATS connector); self-serve company closure.
- Human ratings per requirement (owner request); job templates and duplicate job (Frappe Job Opening Template).

## Later (at the end)
- API keys and webhooks; SSO/SCIM; invoices, payment method and tax details; Spanish and personal time zone;
  departments on jobs; bulk team invite.

## Out of scope
Applicant status pipeline, offers, appointment letters, onboarding, payroll, staffing plans, averaged interview
ratings, a hosted careers site or job board, referral bonuses, custom candidate fields, print-format designer,
two-way ATS stage sync or sending scores to the ATS.

## ATS
Integrate, don't build. Greenhouse first (Assessment Partner API: return only "evidence shared / ready to review"
and a link, never a score), then Ashby and Lever, Workday later; unified API for the long tail only via
`packages/egress`. The invite link in an ATS auto-reply already works with any ATS.

## Overlooked pages added (2026-12-13, owner: add them)
- Everyone: notification center (bell + list); system pages (access denied, session expired, email verification,
  account suspended, maintenance); help center with short role-based articles.
- Employers: getting-started checklist; email previews (invite, revealed, updates, share/digest); book a demo /
  contact sales; quick search (jump to candidate ID, job, page).
- Candidates: email previews; plain-language "what happens to my data" page.
- Operators: operator home (all queues with counts and age); takedown and report queue.
- Selling: guided demo ("Take the tour" with reset); About; What's new.

## Build order (two agents at a time)
1. Human ratings; job templates.
2. Legal and trust pages (drafts for counsel).
3. Employer user account and admin security; data-request tracker; company data export.
4. Notification preferences; sender name and reply-to; company branding.
5. Notification center; system pages; operator home and takedown queue.
6. Help center; getting-started checklist; email previews; candidate data walk-through.
7. Guided demo; book a demo; quick search; About; What's new.
Later items (API keys/webhooks, SSO, invoices, Spanish, departments, bulk invite) at the end.

**Platforms (owner, 2026-12-13):** the employer workspaces (Admin, Recruiter, Hiring manager) and the Operator console are **desktop only** (1024px and wider; narrower screens show "Open Truthboard on a computer"). Candidate pages stay phone-friendly. A dedicated **mobile app** for employers is planned for later and isn't part of this build.

## Enhancements to existing pages
See `docs/page-enhancements.md` (41 items from Frappe HR / desk concepts, plus a "Don't borrow" list). High-priority items
join the build order as batch 2b: job Closes-on with auto-close, pay range on the invite page (pay-transparency states),
change history since publishing, request/inbox/jobs list counts and filters, interviewer feedback status and reminders,
candidate-on-job history and neutral filters, a Reminders settings section, audit log filters with old→new values and
CSV export, and assignee/due dates on "considered without AI ratings" requests.
