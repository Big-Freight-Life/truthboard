/**
 * What the web app knows about signing in. Everything that needs a token (the Convex client, server
 * fetches) depends on this interface, never on Clerk or the stand-in directly. The provider supplies
 * identity only; the role and session type always come from Convex.
 */
export interface AuthTokenSource {
  /** Matches ConvexReactClient.setAuth's fetchToken argument. */
  fetchAccessToken(args: { forceRefreshToken: boolean }): Promise<string | null>;
}
