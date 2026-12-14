# Egress

Server-only outbound request transport. This is the only package allowed to use network APIs. It relies on `packages/core/src/egress.ts` for URL and IP classification, resolves every hostname, rejects any non-public answer, pins the socket lookup to the validated IP, revalidates redirects, and enforces a total timeout and response byte cap.

`resolveTxt(name)` (J1) looks up TXT records only, for public DNS names (no IP literal, no internal suffix such as `localhost`, `internal` or `test`), through the system resolver with a timeout (5 s by default, 30 s at most); it keeps at most 20 records of at most 2,048 characters and treats no record as an empty list. Its one caller is the company domain check (`convex/employer/domainCheck.ts`), which also fetches `https://<domain>/.well-known/truthboard-verify.txt` through the client below (4 KiB, 5 s, no redirects).

Tests use injected DNS and transport adapters plus local HTTP servers; production callers must go through this API and must provide exact host allowlists when the integration has a fixed vendor set.

The lint rule is defense in depth. The enforceable network boundary is a deploy-time network policy, tracked in H2, that restricts outbound access to the egress service.
