# Recruiter components

`company-page.tsx` is the "Admin & team" page (J1), ported from the approved prototype's `company.js`: setup stepper,
create and profile forms, domain verification, submit for review, the reviewer's questions, review history and the team
with its invite dialog. It calls only `api.employer.company` and `api.employer.domainCheck` and shows the server's opaque
error codes through `lib/recruiter/company-copy.ts`. Every rule (work-email domains, who may invite whom, job access,
verification) is decided on the server; the page only displays the state it is given.
