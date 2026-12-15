# Operator components

`operator-console.tsx` renders the company review queue and management controls. It calls only the audited `api.authz.operatorCompanies` operations and displays company, job and membership-role metadata. Do not add candidate data or business rules here.

Every change asks for an "Internal reason (not shown to the company)", which goes to the audit log only. Review,
suspension and reinstatement also take an optional "Message to the company", the only text the company sees in its
review history. The queue lists a company awaiting review only once it was submitted; approved, rejected and suspended companies are always listed.

`operator-header.tsx` is the console's top bar, the shared WS1 `WorkspaceTopBar`: Home, Companies, AI ratings (CP1) and Instance. On a
single-company instance it leaves out Companies (the review queue isn't used there); the mode comes from the public
`api.instance.settings.instance` reader, and the server enforces it. On such an instance, `operator-console.tsx`
(at `/operator/companies` since WS1) shows "Not used on a single-company instance" instead of the queue.

`operator-home.tsx` (WS1) is Operator Home at `/operator`, the operator's landing page (prototype system.js
`opHomePage`): one row per queue the server counts (`api.workspace.shell.operatorHome`), with the open count (shown with a "+" when the
server's read stopped at its cap, for example "1000+") and the oldest item's age. Counts only, never item details. The read is audited and runs once per visit.

`instance-settings.tsx` (IN1) is Operator → Instance: the company mode (single company is unavailable while two or more
companies count, rejected ones never do, or while the only one is suspended, with the server's reason), the optional
instance name, incidents for the public status page, and subprocessor notices with sending off (TODO(NT1): nothing is
stored or sent until the notification outbox exists). On a single-company instance with no approved company it also
lists companies waiting for domain verification, which hold setup, so the operator can reject one with a message to it
(`api.authz.operatorCompanies.queue` and `review`; the server allows only that rejection there). Every read and change
is audited; each audited read runs once per page load (a ref keeps React's development double-mount from repeating it).
Wording lives in `lib/operator/instance-copy.ts`.

WS1 adds the Maintenance section to the Instance page: an audited toggle (`api.instance.settings.setMaintenance`). While
it is on, every candidate and employer page shows Maintenance from the server-side gate; this console and the public
pages, including the status page, stay open so it can be ended.

RC1 adds the Policies section to the Instance page (prototype claims.js `policiesSection`): the current version of the
privacy notice and candidate terms and of the employer terms, and a form to publish a new one
(`api.policy.policies.publish`). The server checks the version, summary and date and audits the publish; the form only
shows its answer. Wording lives in `lib/policy/policy-copy.ts`.

`ai-ratings.tsx` (CP1) is Operator → AI ratings by state at `/operator/ai-ratings` (prototype judgment.js
`aiStatesPage`): the bias audit section (whether ratings are paused, why and since when, and, while paused, the form
that records a new bias audit, the only way to lift the pause), the states with AI ratings on (each with Turn off) and
the others, and the form that turns a state on, which needs a note and is unavailable while paused. The server
(`api.ratings.settings.*`) decides every rule and audits every read and change; the page reads once per visit and again
after a change. TODO(NT1): turning a state on doesn't send the material-change notices yet, and the page doesn't claim
it does.
