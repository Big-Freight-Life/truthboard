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

`settings-page.tsx` is company Settings (E1), ported from the prototype's `settings.js`: Roles and permissions (a
read-only matrix the server builds from Z1's `rights.ts`), Approvals, Notification templates (with a live preview that
composes through core `composeEmail`, so the required lines shown are the ones every send adds), Company defaults and
the company Audit log. Reminders (EN1) and Records (CP2) join with their slices. The routes render inside the `Workspace`
gate with page `rsettings`, which only an Admin opens; every query and save is authorized again on the server
(`api.employer.settings`). The "Settings" link on Admin & team is shown to Admins only, for convenience.

`invite-dialog.tsx` is the job's invite (I1), ported from the prototype's `invite.js` and `sources.js`: the card in the
job editor's rail (published and closed jobs) and the dialog with the invite link, the message composed on the server
from the company's invite template (so its locked lines are always there), links by source (add, copy, remove an unused
one), "Email applicants" (checked and counted on the server; the list is never stored, and nothing is sent until EM1),
and the member's own referral link with its opt-in name. Counts only: whether a shared count is hidden, and what a
referrer may see, come from the server (`api.employer.invites`). Copy lives in `lib/invite/invite-copy.ts`.
