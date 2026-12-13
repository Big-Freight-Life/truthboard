import { convexTest } from "convex-test";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { STAND_IN_ISSUER } from "../identity/authProviders";
import schema from "../schema";
import { modules } from "../test.setup";

// Test identities come from the stand-in provider (enabled for tests in convex/vitest.config.mts).
export const ISSUER = STAND_IN_ISSUER;
export const who = (name: string) => ({ subject: name, issuer: ISSUER });
export const tokenOf = (name: string) => `${ISSUER}|${name}`;

/** A user with a stand-in sign-in identity linked to it, as role choice creates them. */
export async function insertUser(ctx: MutationCtx, name: string, role: "candidate" | "recruiter" | "operator", createdAt = 1): Promise<Id<"users">> {
  const userId = await ctx.db.insert("users", { role, createdAt });
  await ctx.db.insert("identities", { provider: "stand-in", subject: name, tokenIdentifier: tokenOf(name), userId, createdAt });
  return userId;
}

/** A small world: one approved, verified company with a published job; a recruiter member; a visible, eligible candidate. */
export async function buildWorld() {
  const t = convexTest(schema, modules);
  const ids = await t.run(async (ctx) => {
    const user = (name: string, role: "candidate" | "recruiter" | "operator") => insertUser(ctx, name, role);
    const recruiter = await user("recruiter", "recruiter");
    const viewer = await user("viewer", "recruiter");
    const outsider = await user("outsider", "recruiter");
    const candidate = await user("candidate", "candidate");
    const otherCandidate = await user("candidate2", "candidate");
    const operator = await user("operator", "operator");
    const company = await ctx.db.insert("companies", { name: "Acme", website: "https://acme.example", domainVerified: true, status: "approved", revealQuota: 5 });
    const otherCompany = await ctx.db.insert("companies", { name: "Other", website: "https://other.example", domainVerified: true, status: "approved", revealQuota: 5 });
    await ctx.db.insert("memberships", { companyId: company, userId: recruiter, role: "recruiter", status: "active" });
    await ctx.db.insert("memberships", { companyId: company, userId: viewer, role: "viewer", status: "active" });
    await ctx.db.insert("memberships", { companyId: otherCompany, userId: outsider, role: "admin", status: "active" });
    const job = await ctx.db.insert("jobs", { companyId: company, status: "published" });
    const otherJob = await ctx.db.insert("jobs", { companyId: otherCompany, status: "published" });
    for (const c of [candidate, otherCandidate]) {
      await ctx.db.insert("candidateSettings", { userId: c, visible: true, deleted: false });
      await ctx.db.insert("eligibilityDecisions", { candidateId: c, jobId: job, outcome: "allow", version: "test-1" });
    }
    return { recruiter, viewer, outsider, candidate, otherCandidate, operator, company, otherCompany, job, otherJob };
  });
  return { t, ids };
}
