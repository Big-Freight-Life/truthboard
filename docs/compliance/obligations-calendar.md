# Recurring Obligations Calendar

Every recurring legal obligation (bias audits, impact assessments, annual notices, record
reviews, certifications) has a row. A lapse must suspend the affected activity automatically:
each obligation is modeled as prerequisite evidence with an `expiresAt` (see `decideEligibility`),
so an unrenewed obligation denies eligibility without anyone remembering to switch it off.

| Obligation | Register row | Jurisdictions | Owner | Cadence | Next due | Renewal lead time | Report / evidence link | Remediation process | On lapse |
|---|---|---|---|---|---|---|---|---|---|
| (example) Independent bias audit | 4 | US-NY-NYC | | annual | | 60 days | | | Eligibility denies via expired prerequisite `bias_audit` |
