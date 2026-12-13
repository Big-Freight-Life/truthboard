# Web app

Next.js App Router frontend. Route components, view components, styles and client hooks belong here. Keep business rules in `packages/core` and server access behind the typed authorization contract; never implement authorization or call outbound networks directly from this app. The prototype is a visual reference and must not be imported.

Current routes are the empty root shell and `/api/health`. The root shell is served only in local development with `TRUTHBOARD_LOCAL_ONLY=1`; production denies it until the counsel-signed eligibility path lands in S3/S6. Local preview also requires a loopback Host header. Use `npm --workspace @truthboard/web run dev` locally; root checks are `npm run typecheck`, `npm test`, `npm run build`, and `npm run e2e`.

The public pages port the prototype’s shared shell and typography. The browser’s color preference selects the light or dark palette. Sign-in and onboarding actions await S2, the support form is a local interaction demo, and privacy and terms are drafts for review.

## Local test sign-in: bind the dev server to 127.0.0.1

With `E2E_TEST_MODE=1` and `TRUTHBOARD_LOCAL_ONLY=1`, the dev server offers the stand-in session: `POST /api/test-session`, the quick sign-in `GET /api/test-session?as=<subject>&to=/candidate`, and, with `TRUTHBOARD_DEV_AUTO_SIGNIN=<subject>`, a redirect to it from signed-out `/candidate` pages. These only answer a loopback Host header and refuse cross-site requests by their `Sec-Fetch-Site` header (a GET without one is refused). Both headers are chosen by the client, though, so they keep other websites in your browser out, not other machines. `next dev` listens on every network interface by default, so start it bound to loopback:

```bash
npm --workspace @truthboard/web run dev -- --hostname 127.0.0.1
```

The e2e scripts (`playwright.config.ts`, `scripts/gate/e2e.sh`) already do this. Never expose this server through a tunnel, a container port published to other hosts, or `--hostname 0.0.0.0`.

Development uses Next.js’s bundled Webpack mode. With the public routes and nonce CSP, the Turbopack dev server repeatedly reloaded E2E pages on a fresh checkout build. The production build still uses the default bundler.
