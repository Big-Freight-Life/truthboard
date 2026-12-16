# Candidate components

Candidate workspace UI lives here. Components render data from the guarded `convex/candidate` API and do not implement receipt validity, source limits, or approval policy. The route and stand-in session gate live under `apps/web/app/(candidate)/candidate/`. Candidate-facing error copy is mapped in `apps/web/lib/candidate/`.

C4 adds `candidate-frame.tsx` (the onboarding redirect, decided by `account.status`; the top bar; the notice shown while employers can't see the candidate), `onboarding.tsx` (three steps, every consent point off until turned on) and `settings.tsx` (Profile, Sharing, Companies, Notifications, Your data, and the Activity access log). Ported from the prototype's `public.js` onboarding and `account.js` / `notify.js` settings; whether consent is in force, whether a name is already blocked and every other rule comes from the server.

WS1: every candidate page renders inside the server-side gate (`app/(candidate)/candidate/gate.tsx`: the shared
`Workspace`, then the onboarding redirect). Maintenance, an ended session and a wrong workspace are decided on the
server before these components load. The phone-friendly top bar keeps its links and now opens the shared account menu.

RC1: Activity lists the candidate's own policy acceptances and Global Privacy Control record under Privacy
(`api.policy.policies.records`); both are in the export too. The policy update page itself is a WS1 system page.

I1: `invite-banners.tsx` shows the candidate's invites on every candidate page (share with that job, stop sharing,
"Show who referred me") and records a start from an invite link (`/candidate/invite/[code]`, behind the workspace gate).
Whether sharing is possible comes from the server. The public invite page is `components/public/invite-page.tsx`; its
opened count goes through the server action in `app/invite/[code]/actions.ts`, which keeps the browser id in an httpOnly
cookie the page's scripts never see.
