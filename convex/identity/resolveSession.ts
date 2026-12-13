import type { MutationCtx, QueryCtx } from "../_generated/server";

export type Role = "candidate" | "recruiter" | "operator";
export type SessionType = "candidate-web" | "recruiter-web" | "operator-web";

export type Session =
  | { state: "anonymous" }
  | { state: "needs-role"; tokenIdentifier: string }
  | { state: "ready"; tokenIdentifier: string; userId: string; role: Role; sessionType: SessionType };

const SESSION_TYPE: Record<Role, SessionType> = {
  candidate: "candidate-web",
  recruiter: "recruiter-web",
  operator: "operator-web",
};

/**
 * The only place a session is derived. Identity comes from the verified token; the role comes
 * from the database; the session type comes from the role. Nothing the browser sends (a claim in
 * the token, an argument, a header) is read as a role or session type.
 */
export async function resolveSession(ctx: QueryCtx | MutationCtx): Promise<Session> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return { state: "anonymous" };
  const user = await ctx.db
    .query("users")
    .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
    .unique();
  if (!user) return { state: "needs-role", tokenIdentifier: identity.tokenIdentifier };
  return {
    state: "ready",
    tokenIdentifier: identity.tokenIdentifier,
    userId: user._id,
    role: user.role,
    sessionType: SESSION_TYPE[user.role],
  };
}
