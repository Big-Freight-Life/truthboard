import type { IncidentInput, IncidentState, SingleModeBlock, StatusPart } from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN, type InstanceMode, type OperatorPayload } from "./contract";

/**
 * (Z1, spec 14.1) The instance company mode, read by company approval. An instance with no recorded mode, or an
 * ambiguous one (more than one settings row), is `multiple`: an operator reviews every company, the stricter path.
 * Only an explicit, single `single` row makes it a single-company instance. IN1 adds the operator setting.
 */
export async function instanceMode(ctx: QueryCtx): Promise<InstanceMode> {
  // Through the creation-time index: at most two rows are read, enough to tell one row from several.
  const rows = await ctx.db.query("instanceSettings").withIndex("by_creation_time").take(2);
  return rows.length === 1 && rows[0]!.mode === "single" ? "single" : "multiple";
}

/**
 * How a company becomes approved. `multiple`: an operator reviews it. `single`: no operator review; the company is
 * approved once its domain is verified (J1 and IN1 build that path, and refuse a second company).
 */
export function companyApprovalRoute(mode: InstanceMode): "operator_review" | "domain_verification" {
  return mode === "single" ? "domain_verification" : "operator_review";
}

// ---- IN1: the operator's Instance settings, incidents and the public readers. CONTRACT STUBS: every one refuses. ----

/** (IN1) The operator's view of the setting: enums, numbers and ids only (an operator payload). */
export type InstanceSettingsView = {
  mode: InstanceMode;
  blocked: SingleModeBlock | null;
  companyCount: number;
  companyId: Id<"companies"> | null;
  updatedAt: number | null;
};
/** (IN1) `public.instance`: the instance name, and the company a single-company instance is run for once approved. */
export type PublicInstance = { mode: InstanceMode; instanceName: string | null; runFor: { name: string; domain: string | null } | null };
/** (IN1) `public.status`: the status page's incidents, newest first. Never who posted them. */
export type PublicIncident = { id: Id<"incidents">; title: string; part: StatusPart; state: IncidentState; detail: string | null; postedAt: number; resolvedAt: number | null };
export type PublicStatus = { incidents: PublicIncident[] };

/** (IN1) What the operator's Instance page reads: mode, why single is unavailable, company count. Audited. */
export async function readInstanceSettings(_ctx: MutationCtx): Promise<OperatorPayload<InstanceSettingsView>> {
  throw new ConvexError(FORBIDDEN);
}
/** (IN1) Switch between single and multiple companies. Audited. */
export async function setInstanceMode(_ctx: MutationCtx, _mode: InstanceMode): Promise<void> {
  throw new ConvexError(FORBIDDEN);
}
/** (IN1) Set or clear the instance name. Audited. */
export async function setInstanceName(_ctx: MutationCtx, _name: string | null): Promise<void> {
  throw new ConvexError(FORBIDDEN);
}
/** (IN1) Post an incident to the public status page. Audited. */
export async function postIncident(_ctx: MutationCtx, _input: IncidentInput): Promise<void> {
  throw new ConvexError(FORBIDDEN);
}
/** (IN1) Resolve an open incident. Audited. */
export async function resolveIncident(_ctx: MutationCtx, _incidentId: string): Promise<void> {
  throw new ConvexError(FORBIDDEN);
}
/** (IN1) `public.instance`: who this Truthboard is run for. */
export async function publicInstance(_ctx: QueryCtx): Promise<PublicInstance> {
  throw new ConvexError(FORBIDDEN);
}
/** (IN1) `public.status`: incidents for the status page. */
export async function publicStatus(_ctx: QueryCtx): Promise<PublicStatus> {
  throw new ConvexError(FORBIDDEN);
}
