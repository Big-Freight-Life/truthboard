import type { QueryCtx } from "../_generated/server";
import type { InstanceMode } from "./contract";

/**
 * (Z1, spec 14.1) The instance company mode, read by company approval. An instance with no recorded mode, or an
 * ambiguous one (more than one settings row), is `multiple`: an operator reviews every company, the stricter path.
 * Only an explicit, single `single` row makes it a single-company instance. IN1 adds the operator setting.
 */
export async function instanceMode(ctx: QueryCtx): Promise<InstanceMode> {
  const rows = await ctx.db.query("instanceSettings").take(2);
  return rows.length === 1 && rows[0]!.mode === "single" ? "single" : "multiple";
}

/**
 * How a company becomes approved. `multiple`: an operator reviews it. `single`: no operator review; the company is
 * approved once its domain is verified (J1 and IN1 build that path, and refuse a second company).
 */
export function companyApprovalRoute(mode: InstanceMode): "operator_review" | "domain_verification" {
  return mode === "single" ? "domain_verification" : "operator_review";
}
