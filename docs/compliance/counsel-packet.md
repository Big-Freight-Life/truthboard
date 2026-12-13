# Counsel Packet

Send with: the spec (`docs/superpowers/specs/2026-11-05-truthboard-design.md`), `register.md`,
and `legal-research-2026-11-05.md` (our research notes; unverified items are marked).

## Product in one paragraph
A U.S.-only job board. Candidates submit evidence (links, repos, documents) of their AI use. An AI
scores the approved evidence against a job's requirements. Recruiters see identity-masked results
and click Interested to reveal identity; the candidate is notified. A person makes every hiring
decision. Launch is phased by jurisdiction.

## Questions we need written answers to
1. FCRA: does compiling candidate information for employers' hiring decisions make us a consumer
   reporting agency? If so, what must change (disclosures, dispute process, permissible purpose)?
2. Which federal, state and local laws apply, by candidate location, job location and employer
   nexus? Give us applicability rules for remote and multi-location roles and for unknown or
   conflicting locations.
3. Consent: review the onboarding consent text (spec 5, step 2) and the notice and accommodation
   language. Is signup-time consent to identity reveal on Interested sufficient?
4. Bias audit: which laws require an audit, by whom, how often, with what data. Is our
   adverse-impact testing approach (spec 8.2) acceptable, including voluntary self-identification?
5. Retention and legal hold: what records we must keep after a candidate deletes their account,
   for how long, in what custody, by jurisdiction (spec 8.3).
6. Video evidence: any biometric or voice/face issues when we analyze candidate videos?
7. Launch order: which states and localities can open first, and the prerequisites for each,
   including any waiting periods (spec 2, 8.1a).
8. Terms of service and privacy notice requirements for U.S.-only scope.
9. Our exposure as a tool provider (for example, agent-theory liability) and what contract terms
   and insurance you recommend.
10. Scoring, grouping and ordering: the product scores each requirement of a candidate's evidence,
    shows no combined score, lists candidates in a neutral order that is random but fixed per
    recruiter session, and groups them only by whether there is enough usable evidence. Do that
    scoring, grouping or ordering make the product an automated employment decision tool under any
    law that applies (for example NYC Local Law 144)? We assume they do until you say otherwise in
    writing. Tell us what each applicable audit, notice and human-review obligation requires.

## Deliverables we need back (all required before any jurisdiction opens)
- The complete register with "Applies?" decided for every row.
- Approved consent text, candidate notices, accommodation and human-review language.
- The approved bias-audit approach and who performs it.
- The written FCRA determination.
- The retention and legal-hold schedule by jurisdiction.
- The list of jurisdictions cleared to launch, with each one's prerequisites.
- Terms of service and privacy notice.
