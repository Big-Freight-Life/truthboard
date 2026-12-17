import { v } from "convex/values";
import { internal } from "../_generated/api";
import { action, internalMutation, mutation, query } from "../_generated/server";
import {
  checkFactorChange,
  endOtherSessions,
  readAccountHome,
  recordFactorChange,
  saveAccountName,
  signOutOtherSessions,
  signOutSession as signOutSessionAuthz,
  useSignInEmail as useSignInEmailAuthz,
  type FactorChange,
} from "../authz/accountSecurity";
import { applyFactorChange } from "../identity/accountMethods";

/**
 * AC1: Your account (prototype accounts.js). Every function authorizes in convex/authz (`self.account`, an employer
 * member's own rows) in its own transaction. Sign-in method changes go to the identity adapter first, from an action,
 * then Truthboard records them; nothing here can add a passkey, turn two-step on or connect Google (F1).
 */
export const home = query({ args: {}, handler: (ctx) => readAccountHome(ctx) });

export const saveName = mutation({ args: { name: v.string() }, handler: (ctx, { name }) => saveAccountName(ctx, name) });

export const signOutSession = mutation({
  args: { sessionId: v.id("signInSessions") },
  handler: (ctx, { sessionId }) => signOutSessionAuthz(ctx, sessionId),
});

export const signOutOthers = mutation({ args: {}, handler: (ctx) => signOutOtherSessions(ctx) });

/** The rest of a Sign out other sessions past one transaction's share. Scheduled only by `endOtherSessions`. */
export const endOtherSessionsLater = internalMutation({
  args: { userId: v.id("users"), keep: v.union(v.string(), v.null()), subject: v.string(), sessionHours: v.number() },
  handler: async (ctx, args) => {
    await endOtherSessions(ctx, args);
  },
});

export const useSignInEmail = mutation({ args: {}, handler: (ctx) => useSignInEmailAuthz(ctx) });

const factorChange = v.union(
  v.object({ kind: v.literal("removePasskey"), passkeyId: v.string() }),
  v.object({ kind: v.literal("disconnectGoogle") }),
  v.object({ kind: v.literal("turnOffTwoStep") }),
);
const methodsView = v.union(
  v.null(),
  v.object({ twoStep: v.boolean(), google: v.boolean(), passkeys: v.array(v.object({ id: v.string(), name: v.string(), addedAt: v.number() })) }),
);

export const checkFactor = internalMutation({ args: { change: factorChange }, handler: (ctx, { change }) => checkFactorChange(ctx, change) });
export const recordFactor = internalMutation({
  args: { change: factorChange, after: methodsView },
  handler: (ctx, { change, after }) => recordFactorChange(ctx, change, after),
});

async function changeFactor(ctx: Parameters<typeof applyFactorChange>[0], change: FactorChange): Promise<void> {
  // Checked first (who, and whether the policy allows it), then the provider, then recorded and re-checked.
  await ctx.runMutation(internal.employer.account.checkFactor, { change });
  const after = await applyFactorChange(ctx, change);
  await ctx.runMutation(internal.employer.account.recordFactor, { change, after });
}

export const removePasskey = action({ args: { passkeyId: v.string() }, handler: (ctx, { passkeyId }) => changeFactor(ctx, { kind: "removePasskey", passkeyId }) });
export const disconnectGoogle = action({ args: {}, handler: (ctx) => changeFactor(ctx, { kind: "disconnectGoogle" }) });
export const turnOffTwoStep = action({ args: {}, handler: (ctx) => changeFactor(ctx, { kind: "turnOffTwoStep" }) });
