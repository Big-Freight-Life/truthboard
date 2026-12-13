# ATS integration: first workflow

## Product boundary

Truthboard is the evidence review layer. The applicant tracking system (ATS) remains the source of truth for jobs, applicants, and hiring stages. Truthboard owns candidate-approved evidence, evidence assessments and explanations, sharing choices, reveal records, and its own access audit.

## First workflow to support

1. A recruiter opens an applicant in the ATS and chooses **Review work in Truthboard**.
2. The ATS opens the linked Truthboard job and candidate context through an authenticated, short-lived handoff carrying stable ATS job/applicant references. Avoid copying an applicant record into Truthboard unless a later workflow proves it is needed.
3. Truthboard checks the recruiter’s company access, the job context, and the candidate’s sharing state. If the candidate has not shared evidence for that company and job, show the candidate-controlled invitation or an explanation that evidence is unavailable.
4. The recruiter reviews masked evidence, its assessment rationale, and coverage. Saving a profile remains a Truthboard evidence-review action; it does not change ATS stages.
5. If the recruiter chooses to reveal identity, Truthboard performs its existing authorization and quota checks, records who revealed whom for which job, and notifies the candidate through the supported notification channel.
6. The recruiter returns to the ATS to continue the hiring process. Do not write screening decisions or stage changes back in the first version.

## Admin needs

Keep company setup, team membership, roles, and access scopes under **Admin**. Add an **Integrations** section only when there is a real connector to configure. It should show the connected ATS account, authorized scopes, who connected it, sync/link health, and a disconnect action. In the standalone prototype, job management remains available from Admin; once an ATS is connected, Truthboard should consume job context rather than ask recruiters to maintain duplicate jobs.

## What the product does before any ATS connection (spec rev 8, 2026-12-13)

These already exist without a connector, and a connector must not change their rules:

- **Invite link as the ATS auto-reply.** Each job has one invite link; the plain link is meant for the ATS auto-reply, and tagged source links sit beside it (spec 6c). Truthboard keeps totals only, never which applicant used a link, so nothing here can be written back per applicant.
- **Send to my ATS (simulated).** After a reveal, the Next step panel offers Send to my ATS: name, profile link and a link back to the evidence. Truthboard records only "sent" and keeps no stages (spec 6g). With a real connector this becomes the outbound call, through the egress service, under the same reveal check.
- **Decisions, comments and interview feedback stay in Truthboard and are employer-internal** (spec 6, 6e, 6f). Sending feedback to the ATS is an open question (spec 13a item 13); do not add it to the first connection.
- **Job requests** (spec 6d) create Truthboard draft jobs. Once an ATS is connected and owns jobs, decide whether requests stay in Truthboard or defer to the ATS's own requisitions; do not duplicate both.
- **Candidate updates** are fixed messages sent from Truthboard only on the recruiter's Send (spec 6g); they are not ATS stage changes.

## Out of scope for the first connection

- Candidate sourcing, outreach, scheduling, assessments, and HR onboarding systems.
- Two-way applicant or hiring-stage synchronization.
- MCP or autonomous agent access. If added later, begin with read-only access to candidate-approved evidence and keep identity reveal as an explicit human action.

## Success check

A recruiter can move from one ATS applicant to the correct Truthboard evidence review without duplicate job setup, accidental identity disclosure, or uncertainty about which system owns the next step.
