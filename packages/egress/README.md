# Egress

Server-only outbound request transport. This is the only package allowed to use network APIs. It relies on `packages/core/src/egress.ts` for URL and IP classification, resolves every hostname, rejects any non-public answer, pins the socket lookup to the validated IP, revalidates redirects, and enforces a total timeout and response byte cap.

There are no product callers yet. Tests use injected DNS and transport adapters plus local HTTP servers; production callers must go through this API and must provide exact host allowlists when the integration has a fixed vendor set.

The lint rule is defense in depth. The enforceable network boundary is a deploy-time network policy, tracked in H2, that restricts outbound access to the egress service.
