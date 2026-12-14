# Operator components

`operator-console.tsx` renders the company review queue and management controls. It calls only the audited `api.authz.operatorCompanies` operations and displays company, job and membership-role metadata. Do not add candidate data or business rules here.

Every change asks for an "Internal reason (not shown to the company)", which goes to the audit log only. Review,
suspension and reinstatement also take an optional "Message to the company", the only text the company sees in its
review history. The queue lists a company awaiting review only once it was submitted; approved, rejected and suspended companies are always listed.

`operator-header.tsx` is the console's top bar. On a single-company instance it leaves out Companies (the review queue
isn't used there); the mode comes from the public `api.instance.settings.instance` reader, and the server enforces it.
On such an instance, `operator-console.tsx` shows "Not used on a single-company instance" instead of the queue.

`instance-settings.tsx` (IN1) is Operator → Instance: the company mode (single company is unavailable while two or more
companies count, rejected ones never do, or while the only one is suspended, with the server's reason), the optional
instance name, incidents for the public status page, and subprocessor notices with sending off (TODO(NT1): nothing is
stored or sent until the notification outbox exists). On a single-company instance with no approved company it also
lists companies waiting for domain verification, which hold setup, so the operator can reject one with a message to it
(`api.authz.operatorCompanies.queue` and `review`; the server allows only that rejection there). Every read and change
is audited; each audited read runs once per page load (a ref keeps React's development double-mount from repeating it).
Wording lives in `lib/operator/instance-copy.ts`.
