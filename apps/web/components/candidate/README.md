# Candidate components

Candidate workspace UI lives here. Components render data from the guarded `convex/candidate` API and do not implement receipt validity, source limits, or approval policy. The route and stand-in session gate live under `apps/web/app/(candidate)/candidate/`. Candidate-facing error copy is mapped in `apps/web/lib/candidate/`.

C4 adds `candidate-frame.tsx` (the onboarding redirect, decided by `account.status`; the top bar; the notice shown while employers can't see the candidate), `onboarding.tsx` (three steps, every consent point off until turned on) and `settings.tsx` (Profile, Sharing, Companies, Notifications, Your data, and the Activity access log). Ported from the prototype's `public.js` onboarding and `account.js` / `notify.js` settings; whether consent is in force, whether a name is already blocked and every other rule comes from the server.
