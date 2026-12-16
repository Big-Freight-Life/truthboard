import { exportOwnInvites } from "./invites";
import {
  CONSENT_POINTS,
  CONSENT_VERSION,
  MAX_NAME_BLOCKS,
  MAX_OPEN_REQUESTS,
  companyNameKey,
  companyNameProblem,
  consentInForce,
  profileProblem,
  readyForEmployers,
  requestProblem,
  visibleText,
  type ConsentPoints,
  type ProfileInput,
} from "@truthboard/core";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx, type QueryCtx } from "../_generated/server";
import type { Capability } from "./contract";
import { requireActor, requireCapability } from "./guards";
import { accessEntriesFor } from "./logs";
import { privacyRecordsOf } from "./policyState";

/**
 * C4: the candidate's own protected rows (spec 4, 5; build plan C4). Every function takes the `candidate.self`
 * capability `requireCandidate` returns and acts only on `capability.actor.userId`: no candidate id is ever accepted
 * from the caller. These are self-access paths, so they work whatever the candidate's visibility, consent, blocks or
 * company states. Employer visibility is decided by `candidateGate` (index.ts), which reads what is written here.
 */
type Self = Capability<"candidate.self">;
const me = (capability: Self) => capability.actor.userId;
/**
 * (Z2) Every writer starts here: the capability must be for `candidate.self` and carry an actor, checked at runtime
 * (`requireCapability`, `requireActor`) before anything is read or written. Returns the candidate to write for.
 */
const writer = (capability: Self): Id<"users"> => requireActor(requireCapability(capability, "candidate.self", {})).userId;

async function settingsRow(ctx: QueryCtx, candidateId: Id<"users">) {
  return ctx.db.query("candidateSettings").withIndex("by_user", (q) => q.eq("userId", candidateId)).unique();
}

/** The settings row, created on first write. A new row is visible by default: the consent gate keeps it hidden. */
async function ensureSettings(ctx: MutationCtx, candidateId: Id<"users">): Promise<Doc<"candidateSettings">> {
  const existing = await settingsRow(ctx, candidateId);
  if (existing) return existing;
  const id = await ctx.db.insert("candidateSettings", { userId: candidateId, visible: true, deleted: false });
  return (await ctx.db.get(id))!;
}

async function profileRow(ctx: QueryCtx, candidateId: Id<"users">) {
  return ctx.db.query("candidateProfiles").withIndex("by_user", (q) => q.eq("userId", candidateId)).unique();
}

// ---- Account: profile, consent, publication rights ----

export async function readAccount(ctx: QueryCtx, capability: Self) {
  const candidateId = me(capability);
  const settings = await settingsRow(ctx, candidateId);
  const profile = await profileRow(ctx, candidateId);
  const consent = settings?.consent ?? null;
  const rightsAttestedAt = settings?.rightsAttestedAt ?? null;
  return {
    profile: profile ? { name: profile.name, linkedinUrl: profile.linkedinUrl, bio: profile.bio } : null,
    consent,
    consentVersion: CONSENT_VERSION,
    consentInForce: consentInForce(consent),
    rightsAttestedAt,
    // Onboarding is done once rights were attested (its last step, which needs the profile and an in-force consent).
    onboarded: profile !== null && rightsAttestedAt !== null,
    visibleToEmployers: !!settings && settings.visible && !settings.deleted && readyForEmployers({ consent, rightsAttestedAt }),
  };
}

export async function writeProfile(ctx: MutationCtx, capability: Self, input: ProfileInput): Promise<void> {
  const candidateId = writer(capability);
  const problem = profileProblem(input);
  if (problem) throw new ConvexError(problem);
  const fields = { name: visibleText(input.name), linkedinUrl: input.linkedinUrl.trim(), bio: input.bio.trim(), updatedAt: Date.now() };
  const existing = await profileRow(ctx, candidateId);
  if (existing) await ctx.db.patch(existing._id, fields);
  else await ctx.db.insert("candidateProfiles", { userId: candidateId, ...fields });
}

/**
 * Record the candidate's answer to each consent point for the current version. Any point off hides them from every
 * employer read until it is on again; each change is kept in `consentHistory`. A version other than the current one is
 * refused, so a page showing older text can never record an acceptance of it. Returns whether the consent is now in
 * force, so onboarding can tell the candidate to turn every point on.
 */
export async function writeConsent(ctx: MutationCtx, capability: Self, input: { version: string; points: ConsentPoints }): Promise<{ consentInForce: boolean }> {
  const candidateId = writer(capability);
  if (input.version !== CONSENT_VERSION) throw new ConvexError("consent_version_changed");
  const points = Object.fromEntries(CONSENT_POINTS.map((point) => [point, input.points[point] === true])) as ConsentPoints;
  const settings = await ensureSettings(ctx, candidateId);
  const at = Date.now();
  await ctx.db.patch(settings._id, { consent: { version: CONSENT_VERSION, acceptedAt: at, points } });
  await ctx.db.insert("consentHistory", { candidateId, kind: "consent", version: CONSENT_VERSION, points, at });
  return { consentInForce: consentInForce({ version: CONSENT_VERSION, acceptedAt: at, points }) };
}

/** The publication-rights attestation, the last onboarding step: needs the profile and an in-force consent first. */
export async function writeRightsAttestation(ctx: MutationCtx, capability: Self): Promise<void> {
  const candidateId = writer(capability);
  const settings = await ensureSettings(ctx, candidateId);
  if (!(await profileRow(ctx, candidateId)) || !consentInForce(settings.consent)) throw new ConvexError("onboarding_incomplete");
  const at = Date.now();
  await ctx.db.patch(settings._id, { rightsAttestedAt: at });
  await ctx.db.insert("consentHistory", { candidateId, kind: "rights", version: CONSENT_VERSION, at });
}

async function readConsentHistory(ctx: QueryCtx, candidateId: Id<"users">) {
  const rows = await ctx.db.query("consentHistory").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
  return rows.map((row) => ({ kind: row.kind, version: row.version, points: row.points ?? null, at: row.at }));
}

export async function readOwnConsentHistory(ctx: QueryCtx, capability: Self) {
  return readConsentHistory(ctx, me(capability));
}

// ---- Access log ----

async function companyName(ctx: QueryCtx, companyId: Id<"companies"> | undefined): Promise<string | null> {
  if (!companyId) return null;
  return (await ctx.db.get(companyId))?.name ?? null;
}

/**
 * The candidate's own access-log entries, newest first: when, what kind, and which company. Never the person who
 * accessed (`actorId`) and never job details beyond the id: the candidate sees companies, not employees.
 */
export async function readOwnAccessLog(ctx: QueryCtx, capability: Self) {
  const candidateId = me(capability);
  const rows = await accessEntriesFor(ctx, candidateId);
  const blockedIds = new Set((await ctx.db.query("blocks").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect()).map((b) => b.companyId));
  const blockedKeys = new Set((await ctx.db.query("nameBlocks").withIndex("by_candidate_key", (q) => q.eq("candidateId", candidateId)).collect()).map((b) => b.nameKey));
  const out = [];
  for (const row of rows) {
    const name = await companyName(ctx, row.companyId);
    const key = name === null ? "" : companyNameKey(name);
    // Blocked by id first (unblocked from this row), else by a typed name that matches the company's name now.
    const blockedBy = row.companyId && blockedIds.has(row.companyId) ? "company" : key && blockedKeys.has(key) ? "name" : null;
    // The row's own id, never the log's global sequence number (that would reveal other candidates' activity volume).
    out.push({ id: row._id, at: row.at, kind: row.kind, companyId: row.companyId ?? null, companyName: name, blocked: blockedBy !== null, blockedBy, blockedNameKey: blockedBy === "name" ? key : null });
  }
  return out;
}

// ---- Blocks ----

/** Revoke every active reveal grant a company holds for this candidate. A later unblock never restores them. */
/** Revoke a candidate's active grants at one company (blocks by id, by name, and a J1 rename into a name block). */
export async function revokeGrants(ctx: MutationCtx, companyId: Id<"companies">, candidateId: Id<"users">): Promise<void> {
  const grants = await ctx.db.query("revealGrants").withIndex("by_company", (q) => q.eq("companyId", companyId).eq("status", "active")).collect();
  for (const grant of grants) if (grant.candidateId === candidateId) await ctx.db.patch(grant._id, { status: "revoked" });
}

export async function readOwnBlocks(ctx: QueryCtx, capability: Self) {
  const candidateId = me(capability);
  const companies = [];
  for (const row of await ctx.db.query("blocks").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect()) {
    companies.push({ companyId: row.companyId, name: await companyName(ctx, row.companyId), createdAt: row.createdAt ?? null });
  }
  const names = (await ctx.db.query("nameBlocks").withIndex("by_candidate_key", (q) => q.eq("candidateId", candidateId)).collect())
    .map((row) => ({ name: row.name, nameKey: row.nameKey, createdAt: row.createdAt }));
  return { companies, names };
}

/**
 * Block a company the candidate knows of: only one that appears in their own access log. Anything else (an unknown
 * id, another table's id, a company that never accessed them) is the same `not_found`, so ids can't be probed.
 */
export async function blockCompany(ctx: MutationCtx, capability: Self, rawCompanyId: string): Promise<void> {
  const candidateId = writer(capability);
  const companyId = ctx.db.normalizeId("companies", rawCompanyId);
  if (!companyId) throw new ConvexError("not_found");
  const seen = (await accessEntriesFor(ctx, candidateId)).some((row) => row.companyId === companyId);
  if (!seen) throw new ConvexError("not_found");
  const existing = await ctx.db.query("blocks").withIndex("by_candidate_company", (q) => q.eq("candidateId", candidateId).eq("companyId", companyId)).first();
  if (!existing) await ctx.db.insert("blocks", { candidateId, companyId, createdAt: Date.now() });
  await revokeGrants(ctx, companyId, candidateId);
}

/** Remove the candidate's block on a company. Grants revoked by the block stay revoked. */
export async function unblockCompany(ctx: MutationCtx, capability: Self, rawCompanyId: string): Promise<void> {
  const candidateId = writer(capability);
  const companyId = ctx.db.normalizeId("companies", rawCompanyId);
  if (!companyId) return;
  const rows = await ctx.db.query("blocks").withIndex("by_candidate_company", (q) => q.eq("candidateId", candidateId).eq("companyId", companyId)).collect();
  for (const row of rows) await ctx.db.delete(row._id);
}

/**
 * Block by typed name. The answer depends only on the candidate's own blocks, never on which companies exist: this
 * never reads `companies`, and it always schedules the same follow-up step, so the result, error and work done are
 * identical for a name no company has. The candidate gate matches the key at every employer read (so a company
 * created later is covered too); the scheduled step revokes matching companies' existing grants.
 */
export async function blockName(ctx: MutationCtx, capability: Self, name: string): Promise<{ status: "blocked" | "already_blocked" }> {
  const candidateId = writer(capability);
  const problem = companyNameProblem(name);
  if (problem) throw new ConvexError(problem);
  const nameKey = companyNameKey(name);
  const existing = await ctx.db.query("nameBlocks").withIndex("by_candidate_key", (q) => q.eq("candidateId", candidateId).eq("nameKey", nameKey)).first();
  if (existing) return { status: "already_blocked" };
  // The cap depends only on the candidate's own blocks, so it answers the same whatever name was typed.
  const count = (await ctx.db.query("nameBlocks").withIndex("by_candidate_key", (q) => q.eq("candidateId", candidateId)).take(MAX_NAME_BLOCKS)).length;
  if (count >= MAX_NAME_BLOCKS) throw new ConvexError("name_block_limit");
  await ctx.db.insert("nameBlocks", { candidateId, name: visibleText(name), nameKey, createdAt: Date.now() });
  await ctx.scheduler.runAfter(0, internal.authz.candidateAccount.applyNameBlock, { candidateId, nameKey });
  return { status: "blocked" };
}

export async function unblockName(ctx: MutationCtx, capability: Self, nameKey: string): Promise<void> {
  const candidateId = writer(capability);
  const rows = await ctx.db.query("nameBlocks").withIndex("by_candidate_key", (q) => q.eq("candidateId", candidateId).eq("nameKey", nameKey)).collect();
  for (const row of rows) await ctx.db.delete(row._id);
}

/** Internal (scheduled by `blockName` only): revoke the candidate's grants held by companies matching the name. */
export const applyNameBlock = internalMutation({
  args: { candidateId: v.id("users"), nameKey: v.string() },
  handler: async (ctx, { candidateId, nameKey }) => {
    // The block may have been removed before this ran: then there is nothing to apply.
    const still = await ctx.db.query("nameBlocks").withIndex("by_candidate_key", (q) => q.eq("candidateId", candidateId).eq("nameKey", nameKey)).first();
    if (!still) return;
    for (const company of await ctx.db.query("companies").withIndex("by_name_key", (q) => q.eq("nameKey", nameKey)).collect()) {
      await revokeGrants(ctx, company._id, candidateId);
    }
  },
});

// ---- Requests for human review or correction (Z2: `candidateRequests` is a protected table) ----

async function requestRows(ctx: QueryCtx, candidateId: Id<"users">) {
  const rows = await ctx.db.query("candidateRequests").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).order("desc").collect();
  return rows.map((row) => ({ id: row._id, type: row.type, receiptId: row.receiptId ?? null, detail: row.detail, status: row.status, createdAt: row.createdAt }));
}

/** The candidate's own requests, newest first. */
export async function readOwnRequests(ctx: QueryCtx, capability: Self) {
  return requestRows(ctx, me(capability));
}

/**
 * A request for a person to review a decision or for a correction, optionally about one of the candidate's own
 * receipts. It waits as `open`; routing to the employer or operator is RQ1's. At most `MAX_OPEN_REQUESTS` open at once.
 */
export async function createOwnRequest(
  ctx: MutationCtx,
  capability: Self,
  input: { type: "review" | "correct"; receiptId?: Id<"receipts">; detail: string },
): Promise<{ id: Id<"candidateRequests"> }> {
  const candidateId = writer(capability);
  const problem = requestProblem(input.detail);
  if (problem) throw new ConvexError(problem);
  const open = (await ctx.db.query("candidateRequests").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect()).filter((row) => row.status === "open");
  if (open.length >= MAX_OPEN_REQUESTS) throw new ConvexError("request_limit");
  if (input.receiptId) {
    const receipt = await ctx.db.get(input.receiptId);
    if (!receipt || receipt.candidateId !== candidateId) throw new ConvexError("not_found");
  }
  const id = await ctx.db.insert("candidateRequests", {
    candidateId,
    type: input.type,
    ...(input.receiptId ? { receiptId: input.receiptId } : {}),
    detail: visibleText(input.detail),
    status: "open",
    createdAt: Date.now(),
  });
  return { id };
}

// ---- Export (protected part) ----

/**
 * Every protected row about the candidate, for their export: account, identity links, profile, settings, consent
 * history, blocks, access log, requests and eligibility outcomes. Nothing about anyone else: no actor ids, no recruiter ids, no
 * other candidate's rows, and company names only where a row of the candidate's names the company.
 */
export async function exportProtected(ctx: QueryCtx, capability: Self) {
  const candidateId = me(capability);
  const user = await ctx.db.get(candidateId);
  const identities = (await ctx.db.query("identities").withIndex("by_user", (q) => q.eq("userId", candidateId)).collect()).map((row) => ({ provider: row.provider, subject: row.subject, createdAt: row.createdAt }));
  const settings = await settingsRow(ctx, candidateId);
  const profile = await profileRow(ctx, candidateId);
  const eligibility = [];
  for (const row of await ctx.db.query("eligibilityDecisions").withIndex("by_pair", (q) => q.eq("candidateId", candidateId)).collect()) {
    const job = await ctx.db.get(row.jobId);
    eligibility.push({ jobId: row.jobId, company: await companyName(ctx, job?.companyId), outcome: row.outcome, version: row.version });
  }
  return {
    account: user ? { userId: user._id, role: user.role, createdAt: user.createdAt } : null,
    identities,
    profile: profile ? { name: profile.name, linkedinUrl: profile.linkedinUrl, bio: profile.bio, updatedAt: profile.updatedAt } : null,
    settings: settings
      ? { visible: settings.visible, consent: settings.consent ?? null, rightsAttestedAt: settings.rightsAttestedAt ?? null }
      : null,
    consentHistory: await readConsentHistory(ctx, candidateId),
    blocks: await readOwnBlocks(ctx, capability),
    accessLog: await readOwnAccessLog(ctx, capability),
    requests: await requestRows(ctx, candidateId),
    eligibility,
    // I1: the candidate's invites: the job, how they came (invite, source or referral link), and their sharing.
    invites: await exportOwnInvites(ctx, candidateId),
    // RC1: policy acceptances (newest first) and the Global Privacy Control record.
    ...(await privacyRecordsOf(ctx, candidateId).then((r) => ({ policyAcceptances: r.acceptances, globalPrivacyControl: r.globalPrivacyControl }))),
  };
}
