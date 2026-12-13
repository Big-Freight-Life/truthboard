type Env = Record<string, string | undefined>;

// No marker string in this file: it is imported by code that ships to production.
export const STAND_IN_COOKIE = "tb_stand_in";

/** Off unless E2E_TEST_MODE=1, never in production, and never beside a live Clerk key. */
export function isStandInEnabled(env: Env): boolean {
  if (env.NODE_ENV === "production" || env.E2E_TEST_MODE !== "1") return false;
  // Any key that looks live counts, however it is spelled (case, padding, other prefixes): refuse when in doubt.
  const liveKey = (value: string | undefined) => /live/i.test(value ?? "");
  return !liveKey(env.CLERK_SECRET_KEY) && !liveKey(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
}

const AUTO_SUBJECT = /^[a-z0-9][a-z0-9-]{0,63}$/;
const AUTO_PATH = /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?$/;
const AUTO_LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Local development only: when TRUTHBOARD_DEV_AUTO_SIGNIN=<stand-in subject> is set, a signed-out page visit under
 * /candidate is redirected to the local quick sign-in, which sets the stand-in cookie and returns to the same page.
 * Returns the redirect target, or null for "do nothing". Off by default; never in production, without test mode,
 * beside a live Clerk key, or off a loopback host. The quick sign-in route re-checks every one of those itself.
 */
export function devAutoSignInRedirect(input: { env: Env; url: string; cookie: string | null; fetchDest: string | null }): string | null {
  const { env } = input;
  const subject = env.TRUTHBOARD_DEV_AUTO_SIGNIN;
  if (!subject || !AUTO_SUBJECT.test(subject)) return null;
  if (env.NODE_ENV !== "development" || env.TRUTHBOARD_LOCAL_ONLY !== "1" || !isStandInEnabled(env)) return null;
  if (input.fetchDest !== null && input.fetchDest !== "document") return null;
  const url = new URL(input.url);
  if (!AUTO_LOOPBACK.has(url.hostname)) return null;
  if (url.pathname !== "/candidate" && !url.pathname.startsWith("/candidate/")) return null;
  if (!AUTO_PATH.test(url.pathname)) return null;
  if (new RegExp(`(?:^|;\\s*)${STAND_IN_COOKIE}=`).test(input.cookie ?? "")) return null;
  return `/api/test-session?as=${subject}&to=${encodeURIComponent(url.pathname)}`;
}
