import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN, type Capability } from "./contract";
import { authorize } from "./index";

/**
 * (J1) Guards for the employer domain (convex/employer): authorize in the caller's transaction and return the
 * capability, or throw the opaque `forbidden` error. The reason never reaches the browser.
 */
export async function requireCompanySetup(ctx: QueryCtx | MutationCtx): Promise<Capability<"employer.companySetup">> {
  const decision = await authorize(ctx, { op: "employer.companySetup" });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return decision.capability;
}

export async function requireCompanyAdmin(ctx: QueryCtx | MutationCtx, companyId: Id<"companies">): Promise<Capability<"employer.companySettings">> {
  const decision = await authorize(ctx, { op: "employer.companySettings", companyId });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return decision.capability;
}
