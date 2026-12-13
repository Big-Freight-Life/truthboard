type Env = Record<string, string | undefined>;

// No marker string in this file: it is imported by code that ships to production.
export const STAND_IN_COOKIE = "tb_stand_in";

/** Off unless E2E_TEST_MODE=1, never in production, and never beside a live Clerk key. */
export function isStandInEnabled(env: Env): boolean {
  if (env.NODE_ENV === "production" || env.E2E_TEST_MODE !== "1") return false;
  const liveKey = (value: string | undefined) => value?.startsWith("sk_live_") || value?.startsWith("pk_live_");
  return !liveKey(env.CLERK_SECRET_KEY) && !liveKey(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
}
