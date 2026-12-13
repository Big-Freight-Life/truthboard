# Candidate domain

Owns a candidate's sources, extracted excerpts, receipts and upload tickets. Public entry points guard with `requireCandidate` and scope every row to the verified candidate id. Generic HTTPS link ingestion runs as an internal Node action in `ingest.ts`; document originals stay private in Convex storage and are parsed by the default-runtime interface in `packages/documents`. Both paths use the same generation-checked apply mutation, capped plain text, receipt invalidation and candidate-visible failures. Source listing omits storage ids; originals are never served. The domain does not expose candidate data to recruiters; employer readers belong in `convex/authz/`.

## T1 proposals and validation

After successful text link or document ingestion, `sources.applyIngestion` schedules `proposeForSource`. It passes only bounded excerpt ids and text to the receipt generator; strict JSON parsing and `validation.insertProposals` enforce the proposal shape, excerpt ownership, dedupe and open-suggestion cap. Each new suggestion is scheduled for Jev support validation. `receipts.revise` schedules the same check for the new version. Only `validation.recordValidation` can write a validation record; unavailable, unsettled, unsupported and error results leave it null. Video sources are excluded pending V0.
