# Intentionally skipped S1 security stubs

- Import boundary: enforced in S3 (`scripts/tests/import-boundary.test.mjs`).
- No direct fetch: S4 owns the egress boundary and unskips the test.
- Stand-in absent from production: done in S2 (`scripts/tests/stand-in-leak.test.mjs`).

These skips are temporary and tracked. Do not remove them without replacing them with executable checks.
