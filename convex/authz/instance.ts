import {
  approvesAutomatically,
  incident,
  instanceName,
  singleModeBlock,
  type IncidentInput,
  type IncidentState,
  type SingleModeBlock,
  type StatusPart,
} from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN, type InstanceMode } from "./contract";
import { operatorFields, operatorRead, requireActor } from "./guards";
import { authorize } from "./index";
import { appendAudit } from "./logs";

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

// ---- IN1: the operator's Instance settings, incidents and the public readers ----
//
// instanceSettings holds one row at most, written only here. No row means multiple (the operator chooses; nothing is
// approved automatically until then). Two or more rows read as multiple and every write refuses them
// (`instance_settings_ambiguous`), so a write can never pick one of them by accident.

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

/** The most companies counted for the Instance page; past it the page says "1000 or more". */
export const COMPANY_COUNT_LIMIT = 1000;
/** The most incidents the status page lists. */
export const STATUS_INCIDENT_LIMIT = 50;

const fail = (code: string): never => {
  throw new ConvexError(code);
};

/** The one settings row, `null` if none; refuses when the setting is ambiguous (two or more rows). For writers. */
async function settingsForWrite(ctx: QueryCtx): Promise<Doc<"instanceSettings"> | null> {
  const rows = await ctx.db.query("instanceSettings").withIndex("by_creation_time").take(2);
  if (rows.length > 1) return fail("instance_settings_ambiguous");
  return rows[0] ?? null;
}

/** The settings row when it is the one, unambiguous row; else `null`. For readers. */
async function settingsRow(ctx: QueryCtx): Promise<Doc<"instanceSettings"> | null> {
  const rows = await ctx.db.query("instanceSettings").withIndex("by_creation_time").take(2);
  return rows.length === 1 ? rows[0]! : null;
}

/**
 * The companies on this instance, oldest first, at most `COMPANY_COUNT_LIMIT`. TODO(AC1): a closed company will no
 * longer count once AC1 adds closing (prototype `instCompanies`); until then every company row counts.
 */
async function instanceCompanies(ctx: QueryCtx): Promise<Doc<"companies">[]> {
  return ctx.db.query("companies").withIndex("by_creation_time").take(1000);
}

/**
 * The company a single-company instance is run for: the settings' company, on a single-company instance, while that
 * company exists. Set when that company is approved (on verification, or on the switch to single), so once a company
 * verified its domain here no other company can be set up or verified.
 */
export async function singleInstanceCompany(ctx: QueryCtx): Promise<Doc<"companies"> | null> {
  const row = await settingsRow(ctx);
  if (row?.mode !== "single" || !row.companyId) return null;
  return ctx.db.get(row.companyId);
}

/**
 * (IN1) Approve `company` without an operator review, if this is a single-company instance and it qualifies
 * (`approvesAutomatically`: verified domain, waiting for approval), and record it as the instance company. A company
 * already approved is recorded too. Audited as the system. Returns whether the company is now the instance company.
 * Called by `recordDomainCheck` after verification and by the switch to single; both run in one transaction with it,
 * and both patch the one settings row, so two companies verifying at once conflict and one is retried (and refused).
 */
export async function approveSingleCompany(ctx: MutationCtx, company: Doc<"companies">): Promise<boolean> {
  const row = await settingsRow(ctx);
  if (row?.mode !== "single") return false;
  if (approvesAutomatically("single", company)) {
    await ctx.db.patch(company._id, { status: "approved" });
    await ctx.db.insert("companyReviewNotes", { companyId: company._id, from: "system", action: "Company approved automatically", at: Date.now() });
    await appendAudit(ctx, { actorId: "system", action: "company.approve.auto", targetKind: "company", targetId: company._id });
  } else if (!(company.status === "approved" && company.domainVerified)) {
    return false;
  }
  await ctx.db.patch(row._id, { companyId: company._id });
  return true;
}

/** (IN1) What the operator's Instance page reads: mode, why single is unavailable, company count. Audited. */
export async function readInstanceSettings(ctx: MutationCtx) {
  return operatorRead(ctx, { op: "instance.settings" }, async (capability) => {
    const actor = requireActor(capability);
    const row = await settingsRow(ctx);
    const companies = await instanceCompanies(ctx);
    await appendAudit(ctx, { actorId: actor.userId, action: "instance.read", targetKind: "instance", targetId: "settings" });
    const view: InstanceSettingsView = {
      mode: await instanceMode(ctx),
      blocked: singleModeBlock(companies),
      companyCount: companies.length,
      companyId: row?.companyId ?? null,
      updatedAt: row?.updatedAt ?? null,
    };
    return operatorFields(capability, view, ["mode", "blocked", "companyCount", "companyId", "updatedAt"]);
  });
}

/**
 * (IN1) Switch between single and multiple companies. Multiple → single is refused while two or more companies exist,
 * or while the only one is suspended or rejected (switching approves it by the same rule as setup); nothing is ever
 * removed. Single → multiple always works and keeps every company as it is. Unchanged: nothing written or logged.
 */
export async function setInstanceMode(ctx: MutationCtx, mode: InstanceMode): Promise<void> {
  await operatorRead(ctx, { op: "instance.settings" }, async (capability) => {
    const actor = requireActor(capability);
    const row = await settingsForWrite(ctx);
    const from = await instanceMode(ctx);
    if (from === mode) return null;
    const companies = mode === "single" ? await instanceCompanies(ctx) : [];
    if (mode === "single") {
      const blocked = singleModeBlock(companies);
      if (blocked) fail(blocked);
    }
    const now = Date.now();
    // The previous instance company is cleared (or replaced just below) only by a switch to single.
    if (row) await ctx.db.patch(row._id, { mode, updatedAt: now, ...(mode === "single" ? { companyId: undefined } : {}) });
    else await ctx.db.insert("instanceSettings", { mode, updatedAt: now });
    await appendAudit(ctx, { actorId: actor.userId, action: `instance.mode.${mode}`, targetKind: "instance", targetId: "settings", reason: `from ${from}` });
    // `companies` is empty unless switching to single, where it holds at most one (more is refused above).
    if (companies.length === 1) await approveSingleCompany(ctx, companies[0]!);
    return null;
  });
}

/** (IN1) Set or clear the instance name (at most 60 characters). Audited. */
export async function setInstanceName(ctx: MutationCtx, name: string | null): Promise<void> {
  await operatorRead(ctx, { op: "instance.settings" }, async (capability) => {
    const actor = requireActor(capability);
    const row = await settingsForWrite(ctx);
    const checked = instanceName(name);
    if ("problem" in checked) return fail(checked.problem);
    const now = Date.now();
    if (row) await ctx.db.patch(row._id, { instanceName: checked.name ?? undefined, updatedAt: now });
    // No row yet: the instance stays multiple (the stricter default) until the operator chooses.
    else await ctx.db.insert("instanceSettings", { mode: "multiple", ...(checked.name ? { instanceName: checked.name } : {}), updatedAt: now });
    await appendAudit(ctx, { actorId: actor.userId, action: checked.name ? "instance.name.set" : "instance.name.clear", targetKind: "instance", targetId: "settings" });
    return null;
  });
}

/**
 * (IN1) Post an incident to the public status page. Audited. Not sent to anyone: TODO(NT1) subscribers are told once
 * the notification outbox exists. Nothing pretends to send it.
 */
export async function postIncident(ctx: MutationCtx, input: IncidentInput): Promise<void> {
  await operatorRead(ctx, { op: "instance.settings" }, async (capability) => {
    const actor = requireActor(capability);
    const checked = incident(input);
    if ("problem" in checked) return fail(checked.problem);
    const incidentId = await ctx.db.insert("incidents", {
      title: checked.title,
      part: checked.part,
      state: checked.state,
      ...(checked.detail ? { detail: checked.detail } : {}),
      postedAt: Date.now(),
      postedBy: actor.userId,
    });
    await appendAudit(ctx, { actorId: actor.userId, action: "incident.post", targetKind: "incident", targetId: incidentId });
    return null;
  });
}

/** (IN1) Resolve an open incident. Audited. */
export async function resolveIncident(ctx: MutationCtx, rawIncidentId: string): Promise<void> {
  await operatorRead(ctx, { op: "instance.settings" }, async (capability) => {
    const actor = requireActor(capability);
    const incidentId = ctx.db.normalizeId("incidents", rawIncidentId);
    const row = incidentId ? await ctx.db.get(incidentId) : null;
    if (!row) return fail("not_found");
    if (row.state === "resolved") return fail("already_resolved");
    await ctx.db.patch(row._id, { state: "resolved", resolvedAt: Date.now() });
    await appendAudit(ctx, { actorId: actor.userId, action: "incident.resolve", targetKind: "incident", targetId: row._id });
    return null;
  });
}

/**
 * (IN1) `public.instance`: who this Truthboard is run for. The company is named only on a single-company instance,
 * once it is approved: its name and domain are already public on its job pages. Nothing else is read out.
 */
export async function publicInstance(ctx: QueryCtx): Promise<PublicInstance> {
  const decision = await authorize(ctx, { op: "public.instance" });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  const row = await settingsRow(ctx);
  const mode = await instanceMode(ctx);
  const company = await singleInstanceCompany(ctx);
  return {
    mode,
    instanceName: row?.instanceName ?? null,
    runFor: company?.status === "approved" ? { name: company.name, domain: company.domain ?? null } : null,
  };
}

/** (IN1) `public.status`: the newest incidents for the status page, never who posted them. */
export async function publicStatus(ctx: QueryCtx): Promise<PublicStatus> {
  const decision = await authorize(ctx, { op: "public.status" });
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  const rows = await ctx.db.query("incidents").withIndex("by_posted").order("desc").take(50);
  return {
    incidents: rows.map((row) => ({
      id: row._id,
      title: row.title,
      part: row.part,
      state: row.state,
      detail: row.detail ?? null,
      postedAt: row.postedAt,
      resolvedAt: row.resolvedAt ?? null,
    })),
  };
}
