import { POLICY_KINDS, policyKindFor, type PolicyKind } from "@truthboard/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * RC1: where a policy stands, for the authorization checks (`authorize`, `candidateGate`) and the workspace gate. No
 * authorization of its own and no import of it, so the checks can call it. Reads only.
 */

/**
 * The current version of a policy: the newest published, or `null` before its first. Publishing refuses any version
 * not after the current one, so the newest row is also the highest version.
 */
export async function currentPolicy(ctx: QueryCtx, kind: PolicyKind): Promise<Doc<"policyVersions"> | null> {
  return ctx.db.query("policyVersions").withIndex("by_kind", (q) => q.eq("kind", kind)).order("desc").first();
}

/** This person's newest acceptance of the policy, or `null`. */
export async function latestAcceptance(ctx: QueryCtx, userId: Id<"users">, kind: PolicyKind): Promise<Doc<"policyAcceptances"> | null> {
  return ctx.db.query("policyAcceptances").withIndex("by_user_kind", (q) => q.eq("userId", userId).eq("kind", kind)).order("desc").first();
}

/**
 * Whether this person has accepted the current version of the policy: their newest acceptance is of that very version
 * (by id, not by number). True while no version is published: nothing is asked before the first.
 */
export async function policyAccepted(ctx: QueryCtx, userId: Id<"users">, kind: PolicyKind): Promise<boolean> {
  const current = await currentPolicy(ctx, kind);
  if (!current) return true;
  return (await latestAcceptance(ctx, userId, kind))?.versionId === current._id;
}

/** The policy this account must accept before continuing, or `null` (accepted, none published, or an operator). */
export async function duePolicy(ctx: QueryCtx, userId: Id<"users">, role: "candidate" | "recruiter" | "operator"): Promise<PolicyKind | null> {
  const kind = policyKindFor(role);
  if (kind === null) return null;
  return (await policyAccepted(ctx, userId, kind)) ? null : kind;
}

export type OwnPrivacyRecords = {
  acceptances: { kind: PolicyKind; version: string; at: number }[];
  globalPrivacyControl: { at: number } | null;
};

/** How many of a person's acceptances their records list: far more than any real account gathers. */
const RECORDS_LIMIT = 200;

/** A person's acceptances (newest first) and GPC record: the caller's Activity, and the candidate export. */
export async function privacyRecordsOf(ctx: QueryCtx, userId: Id<"users">): Promise<OwnPrivacyRecords> {
  // Newest first within each kind (the index orders by kind, then creation), so past the cap the newest survive; the
  // kinds are then merged and cut to the cap again, so the list is the person's newest acceptances of either kind.
  const perKind = await Promise.all(
    POLICY_KINDS.map((kind) => ctx.db.query("policyAcceptances").withIndex("by_user_kind", (q) => q.eq("userId", userId).eq("kind", kind)).order("desc").take(RECORDS_LIMIT)),
  );
  const acceptances = perKind.flat().sort((a, b) => b.at - a.at).slice(0, RECORDS_LIMIT);
  const gpc = await ctx.db.query("gpcSignals").withIndex("by_user", (q) => q.eq("userId", userId)).first();
  return {
    acceptances: acceptances.map((row) => ({ kind: row.kind, version: row.version, at: row.at })),
    globalPrivacyControl: gpc ? { at: gpc.at } : null,
  };
}
