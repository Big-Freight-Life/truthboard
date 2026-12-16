# Workspace shell (WS1)

Ported from the prototype's `app.js` (top bar, More menu, account menu, desktop-only note) and `system.js` (system
pages).

- `workspace.tsx`: every workspace page renders inside `Workspace` (a server component). It reads the session cookie
  and asks the gate on the server (`lib/workspace/gate-server.ts`, `api.workspace.shell.gate`). When the gate says
  open, the page gets the session. Otherwise the system page it names renders instead, so a denied page's code and data
  never reach the browser. `workspaceMetadata` gives the matching tab title from the same cached read.
- `system-pages.tsx`: Access denied, Session expired, Sign in, Account suspended, Maintenance, Not available (the
  backend couldn't be asked) and Check your email. Plain public pages: no session data, no client code. (RC1) Policy
  update is the exception: `policy-update.tsx` reads the person's own policy status and accepts the version it shows
  with their session, so the gate hands it the token. It shows "Download my data" for candidates (account deletion
  waits for S6) and Sign out for employer users. It doesn't offer closing the company (AC1's Settings → Data): that page is behind the
  same policy gate.
- `gpc-recorder.tsx` (RC1): when the browser sends a Global Privacy Control signal, records it once on the signed-in
  account. Rendered on every open workspace page and on Policy update.
  `TODO(F1)`: Sign in, Sign in again and Sign out work once sign-in opens. `TODO(F1, NT1)`: Check your email gets its
  resend.
- `top-bar.tsx`: the employer and operator top bar (at most six links, the rest under More, which closes on an
  outside click and on Escape), the workspace switcher (only for an account that can open two or more workspaces; none
  can yet), the account menu (also used by the candidate bar) and the desktop-only note below 1024px.
- Wording lives in `lib/workspace/system-copy.ts`. Nothing here decides access: links only.
