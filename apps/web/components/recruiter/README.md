# Recruiter components

`company-page.tsx` is the "Admin & team" page (J1), ported from the approved prototype's `company.js`: setup stepper,
create and profile forms, domain verification, submit for review, the reviewer's questions, review history and the team
with its invite dialog. It calls only `api.employer.company` and `api.employer.domainCheck` and shows the server's opaque
error codes through `lib/recruiter/company-copy.ts`. Every rule (work-email domains, who may invite whom, job access,
verification) is decided on the server; the page only displays the state it is given.

The profile form never fills in a value the company did not give: an empty industry, size or state shows its "Select…"
choice, which the form requires. The name field is read-only once the company is approved or suspended (the server
refuses a rename then). Review history shows the reviewer's optional message to the company, never the operator's
internal reason, and Truthboard's own notices (such as a released domain claim) as "Truthboard".

WS1: the page renders inside the server-side `Workspace` gate (a Recruiter, hiring manager or viewer gets Access denied
from the server before any of this code loads) and uses the shared `WorkspaceTopBar`. An Admin sees Getting started
(prototype system.js `gsChecklist`): the steps the server reads from the company, and Dismiss and Undo, saved for that
Admin through `api.workspace.shell.setGettingStarted`. `TODO(J2, I1, R1)`: the job, requirements, invite and review
steps join once their pages exist.
