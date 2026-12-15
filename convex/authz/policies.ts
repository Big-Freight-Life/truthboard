import { POLICY_KINDS, policyDraftProblem, policyKindFor, policySummary, type PolicyKind } from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN } from "./contract";
import { operatorRead, requireActor, requireCapability } from "./guards";
import { authorize } from "./index";
import { appendAudit } from "./logs";
import { currentPolicy, latestAcceptance, privacyRecordsOf, type OwnPrivacyRecords } from "./policyState";

/**
 * RC1: policy versions and re-consent (prototype claims.js). Publishing is operator-only and audited
 * (`operator.policies`); the current versions are public (`public.policyVersions`); accepting, the caller's own
 * status, their records and a Global Privacy Control signal are the caller's own (`self.policyAcceptance`).
 * The checks that hide a candidate and refuse an employer user live in `authorize` and `candidateGate` (policyState.ts).
 */

export type PublicPolicy = { version: string; summary: string; effective: string; publishedAt: number };
export type PublicPolicies = Record<PolicyKind, PublicPolicy | null>;

export type OwnPolicyStatus = {
  /** The policy this account accepts, or `null` (an operator). */
  kind: PolicyKind | null;
  current: PublicPolicy | null;
  accepted: { version: string; at: number } | null;
  /** A current version exists and this account hasn't accepted it. */
  due: boolean;
};

export type { OwnPrivacyRecords } from "./policyState";

const fail = (code: string): never => {
  throw new ConvexError(code);
};

/** What anyone may see of a version: never who published it. */
const shown = (row: Doc<"policyVersions"> | null): PublicPolicy | null =>
  row ? { version: row.version, summary: row.summary, effective: row.effective, publishedAt: row.publishedAt } : null;

/** `public.policyVersions`: the current version of each policy, never who published it. */
export async function publicPolicies(ctx: QueryCtx): Promise<PublicPolicies> {
  const decision = await authorize(ctx, { op: "public.policyVersions" });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return { candidate: shown(await currentPolicy(ctx, "candidate")), employer: shown(await currentPolicy(ctx, "employer")) };
}

/**
 * `operator.policies`: publish a new version (prototype `publishPolicy`). It is the current version at once: people who
 * accepted an older one are asked again, and candidates who haven't accepted it are hidden from employers. Audited.
 */
export async function publishPolicy(ctx: MutationCtx, input: { kind: string; version: string; summary: string; effective: string }): Promise<void> {
  await operatorRead(ctx, { op: "operator.policies" }, async (capability) => {
    const actor = requireActor(capability);
    const kind = (POLICY_KINDS as readonly string[]).includes(input.kind) ? (input.kind as PolicyKind) : null;
    const current = kind ? await currentPolicy(ctx, kind) : null;
    const problem = policyDraftProblem(input, current?.version ?? null);
    if (problem || !kind) return fail(problem ?? "invalid_kind");
    const versionId = await ctx.db.insert("policyVersions", {
      kind,
      version: input.version,
      summary: policySummary(input.summary),
      effective: input.effective,
      publishedBy: actor.userId,
      publishedAt: Date.now(),
    });
    await appendAudit(ctx, { actorId: actor.userId, action: `policy.publish.${kind}`, targetKind: "policy", targetId: versionId });
    return null;
  });
}

/** The caller, for a `self.policyAcceptance` read or write. */
async function self(ctx: QueryCtx) {
  const decision = await authorize(ctx, { op: "self.policyAcceptance" });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  const capability = requireCapability(decision.capability, "self.policyAcceptance", {});
  return { capability, actor: requireActor(capability) };
}

/** `self.policyAcceptance`: the caller's own policy, its current version and what they accepted. */
export async function ownPolicyStatus(ctx: QueryCtx): Promise<OwnPolicyStatus> {
  const { actor } = await self(ctx);
  const kind = policyKindFor(actor.role);
  if (kind === null) return { kind: null, current: null, accepted: null, due: false };
  const current = await currentPolicy(ctx, kind);
  const accepted = await latestAcceptance(ctx, actor.userId, kind);
  return {
    kind,
    current: shown(current),
    accepted: accepted ? { version: accepted.version, at: accepted.at } : null,
    due: current !== null && accepted?.versionId !== current._id,
  };
}

/**
 * `self.policyAcceptance`: accept the current version of the caller's own policy (prototype `acceptPolicy`). The page
 * names the version it showed: if a newer one was published since, nothing is recorded (`policy_version_changed`), so
 * nobody accepts text they weren't shown. Accepting again records nothing. Not audited: it is the person's own record.
 */
export async function acceptPolicy(ctx: MutationCtx, input: { kind: string; version: string }): Promise<void> {
  const { actor } = await self(ctx);
  const kind = policyKindFor(actor.role);
  if (kind === null || input.kind !== kind) return fail("wrong_policy");
  const current = await currentPolicy(ctx, kind);
  if (!current) return fail("no_policy");
  if (current.version !== input.version) return fail("policy_version_changed");
  if ((await latestAcceptance(ctx, actor.userId, kind))?.versionId === current._id) return;
  await ctx.db.insert("policyAcceptances", { userId: actor.userId, kind, versionId: current._id, version: current.version, at: Date.now() });
}

/**
 * `self.policyAcceptance`: the browser sent a Global Privacy Control signal (prototype `noteGpc`). Recorded once on the
 * account, whatever the policy state; Truthboard doesn't sell or share personal information, so nothing else changes.
 */
export async function recordGpc(ctx: MutationCtx): Promise<{ recorded: boolean }> {
  const { actor } = await self(ctx);
  if (await ctx.db.query("gpcSignals").withIndex("by_user", (q) => q.eq("userId", actor.userId)).first()) return { recorded: false };
  await ctx.db.insert("gpcSignals", { userId: actor.userId, at: Date.now() });
  return { recorded: true };
}

/** `self.policyAcceptance`: the caller's own acceptances and GPC record (candidate Activity). */
export async function ownPrivacyRecords(ctx: QueryCtx): Promise<OwnPrivacyRecords> {
  // Read by the caller's own id, from the session: never an id from the request.
  const { actor } = await self(ctx);
  return privacyRecordsOf(ctx, actor.userId);
}
