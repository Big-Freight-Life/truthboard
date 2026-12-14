# Operator components

`operator-console.tsx` renders the company review queue and management controls. It calls only the audited `api.authz.operatorCompanies` operations and displays company, job and membership-role metadata. Do not add candidate data or business rules here.

Every change asks for an "Internal reason (not shown to the company)", which goes to the audit log only. Review,
suspension and reinstatement also take an optional "Message to the company", the only text the company sees in its
review history. The queue lists a company awaiting review only once it was submitted; approved, rejected and suspended companies are always listed.
