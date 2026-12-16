/**
 * Whether a deployment URL is loopback (a local Convex backend). A leaf module, so any authz file can use it without an
 * import cycle; `e2eSeed.ts` re-exports it for the smoke and seeding guards.
 */
export function isLoopbackUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    const host = new URL(value).hostname;
    return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
  } catch { return false; }
}
