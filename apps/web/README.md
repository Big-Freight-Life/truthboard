# Web app

Next.js App Router frontend. Route components, view components, styles and client hooks belong here. Keep business rules in `packages/core` and server access behind the typed authorization contract; never implement authorization or call outbound networks directly from this app. The prototype is a visual reference and must not be imported.

Current routes are the empty root shell and `/api/health`. The root shell is served only in local development with `TRUTHBOARD_LOCAL_ONLY=1`; production denies it until the counsel-signed eligibility path lands in S3/S6. Local preview also requires a loopback Host header. Use `npm --workspace @truthboard/web run dev` locally; root checks are `npm run typecheck`, `npm test`, `npm run build`, and `npm run e2e`.

The public pages port the prototype’s shared shell and typography. The browser’s color preference selects the light or dark palette. Sign-in and onboarding actions await S2, the support form is a local interaction demo, and privacy and terms are drafts for review.

Development uses Next.js’s bundled Webpack mode. With the public routes and nonce CSP, the Turbopack dev server repeatedly reloaded E2E pages on a fresh checkout build. The production build still uses the default bundler.
