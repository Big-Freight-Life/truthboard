import type { QueryCtx } from "../_generated/server";
import type { InstanceMode } from "./contract";

/** Deny-all stub (Z1 contract first): replaced by the real reader. */
export async function instanceMode(_ctx: QueryCtx): Promise<InstanceMode> {
  throw new Error("not implemented");
}

export function companyApprovalRoute(_mode: InstanceMode): "operator_review" | "domain_verification" {
  throw new Error("not implemented");
}
