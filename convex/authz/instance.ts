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
import type { DatabaseReader, DatabaseWriter, MutationCtx, QueryCtx } from "../_generated/server";
import { FORBIDDEN, type InstanceMode } from "./contract";
import { operatorFields, operatorRead, requireActor } from "./guards";
import { authorize } from "./index";
import { appendCompanyAudit } from "./companySettings";
import { appendAudit } from "./logs";
import type { Migration } from "./migrations";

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
  /** (WS1) Maintenance, as an operator enum. */
  maintenance: "on" | "off";
};
/** (IN1) `public.instance`: the instance name, and the company a single-company instance is run for once approved. */
export type PublicInstance = {
  mode: InstanceMode;
  instanceName: string | null;
  runFor: { name: string; domain: string | null } | null;
  /** (WS1) Maintenance is on: candidate and employer pages show Maintenance; the status page says so. */
  maintenance: boolean;
};
/** (IN1) `public.status`: the status page's incidents, newest first. Never who posted them. */
export type PublicIncident = { id: Id<"incidents">; title: string; part: StatusPart; state: IncidentState; detail: string | null; postedAt: number; resolvedAt: number | null };
export type PublicStatus = { incidents: PublicIncident[] };

/** The most companies counted for the Instance page; at the cap the page says "1000+". */
export const COMPANY_COUNT_LIMIT = 1000;
/** The statuses that count on an instance: every status but `rejected` (`countsOnInstance`). */
const COUNTED_STATUSES = ["unreviewed", "needs-info", "approved", "suspended"] as const;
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

/**
 * (IN1 follow-up) Test cleanup only, called by the gated e2e seed `resetInstanceToMultiple`: puts a single-company
 * setting back to multiple, with no audit entry (an operator switch goes through `setInstanceMode`). Returns whether
 * it changed anything; a missing row already reads as multiple.
 */
export async function resetToMultipleForE2e(ctx: MutationCtx): Promise<boolean> {
  const row = await settingsForWrite(ctx);
  if (!row || row.mode === "multiple") return false;
  await ctx.db.patch(row._id, { mode: "multiple", companyId: undefined, updatedAt: Date.now() });
  return true;
}

/**
 * (WS1) Maintenance is on: an explicit `true` on the one settings row. No row is off. Two or more rows make the setting
 * ambiguous, which every writer refuses (`instance_settings_ambiguous`), so maintenance fails closed: on for every
 * candidate and employer page until the duplicate row is removed. The operator workspace stays open, as it always does.
 */
export async function maintenanceOn(ctx: QueryCtx): Promise<boolean> {
  const rows = await ctx.db.query("instanceSettings").withIndex("by_creation_time").take(2);
  if (rows.length > 1) return true;
  return rows[0]?.maintenance === true;
}

/** The settings row when it is the one, unambiguous row; else `null`. For readers. */
async function settingsRow(ctx: QueryCtx): Promise<Doc<"instanceSettings"> | null> {
  const rows = await ctx.db.query("instanceSettings").withIndex("by_creation_time").take(2);
  return rows.length === 1 ? rows[0]! : null;
}

/**
 * Up to `limit` companies that count on this instance (every status but rejected), through the status index. Each
 * status is its own index range, and a writer that adds a company inserts into one of them, so two transactions that
 * both read these ranges and both add a company conflict: Convex's OCC retries one, which then sees the other's row.
 * TODO(AC1): a closed company will stop counting once AC1 adds closing (prototype `instCompanies`).
 */
export async function countedCompanies(db: DatabaseReader, limit: number): Promise<Doc<"companies">[]> {
  const out: Doc<"companies">[] = [];
  for (const status of COUNTED_STATUSES) {
    if (out.length >= limit) break;
    out.push(...(await db.query("companies").withIndex("by_status", (q) => q.eq("status", status)).take(limit - out.length)));
  }
  return out;
}

/**
 * (IN1) Whether company setup is closed: a single-company instance with any company that counts, verified or not
 * (prototype `instSetupClosed`). An unverified claim holds setup until it verifies or the operator rejects it.
 */
export async function singleModeSetupClosed(ctx: QueryCtx): Promise<boolean> {
  if ((await instanceMode(ctx)) !== "single") return false;
  return (await countedCompanies(ctx.db, 1)).length > 0;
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
    await appendCompanyAudit(ctx, { companyId: company._id, area: "company", action: "company.review.approved", changes: [{ field: "status", from: company.status, to: "approved" }] });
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
    // The decision needs two companies at most; the displayed count reads up to the cap, which the page shows as "1000+".
    const blocked = singleModeBlock(await countedCompanies(ctx.db, 2));
    const companyCount = (await countedCompanies(ctx.db, COMPANY_COUNT_LIMIT)).length;
    await appendAudit(ctx, { actorId: actor.userId, action: "instance.read", targetKind: "instance", targetId: "settings" });
    const view: InstanceSettingsView = {
      mode: await instanceMode(ctx),
      blocked,
      companyCount,
      companyId: row?.companyId ?? null,
      updatedAt: row?.updatedAt ?? null,
      maintenance: (await maintenanceOn(ctx)) ? "on" : "off",
    };
    return operatorFields(capability, view, ["mode", "blocked", "companyCount", "companyId", "updatedAt", "maintenance"]);
  });
}

/**
 * (IN1) Switch between single and multiple companies. Multiple → single is refused while two or more companies count
 * (rejected ones never do), or while the only one is suspended (switching approves it by the same rule as setup);
 * nothing is ever removed. Single → multiple always works and keeps every company as it is. Unchanged: nothing written or logged.
 */
export async function setInstanceMode(ctx: MutationCtx, mode: InstanceMode): Promise<void> {
  await operatorRead(ctx, { op: "instance.settings" }, async (capability) => {
    const actor = requireActor(capability);
    const row = await settingsForWrite(ctx);
    const from = await instanceMode(ctx);
    if (from === mode) return null;
    // Two counted companies at most decide the switch (rejected ones never count).
    const companies = mode === "single" ? await countedCompanies(ctx.db, 2) : [];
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
 * (WS1) Turn maintenance on or off. Candidate and employer pages then show Maintenance from the workspace gate; the
 * operator workspace and the public pages stay reachable, so it can be ended. Audited; unchanged writes nothing. With no
 * settings row yet the instance stays multiple: maintenance never picks a mode.
 */
export async function setMaintenance(ctx: MutationCtx, on: boolean): Promise<void> {
  await operatorRead(ctx, { op: "instance.settings" }, async (capability) => {
    const actor = requireActor(capability);
    const row = await settingsForWrite(ctx);
    if ((row?.maintenance === true) === on) return null;
    const now = Date.now();
    if (row) await ctx.db.patch(row._id, { maintenance: on, updatedAt: now });
    else await ctx.db.insert("instanceSettings", { mode: "multiple", maintenance: on, updatedAt: now });
    await appendAudit(ctx, { actorId: actor.userId, action: on ? "instance.maintenance.on" : "instance.maintenance.off", targetKind: "instance", targetId: "settings" });
    return null;
  });
}

/** (WS1) e2e cleanup only (`e2eSeed.endMaintenance`): maintenance off, without an audit entry. */
export async function endMaintenanceForE2e(ctx: MutationCtx): Promise<boolean> {
  // Duplicate rows hold maintenance on (see maintenanceOn), so a failed run that left one must not strand the next run:
  // keep the oldest row and its mode, delete the rest, then end maintenance on the one left. Test-only (seed gates).
  const [row, ...extra] = await ctx.db.query("instanceSettings").withIndex("by_creation_time").take(10);
  if (!row) return false;
  for (const duplicate of extra) await ctx.db.delete(duplicate._id);
  if (row.maintenance !== true) return extra.length > 0;
  await ctx.db.patch(row._id, { maintenance: false, updatedAt: Date.now() });
  return true;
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
    maintenance: await maintenanceOn(ctx),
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

// ---- IN1: the default mode for an instance with no recorded setting (SC1 migration) ----

/**
 * The mode to record for an instance that has none (spec 14.1: single company is the default for a new instance).
 * Single when no company counts, or when the only one needs no approval now: it is not verified yet (it is approved,
 * with its audit entry, once it verifies) or it is already approved and verified (it becomes the instance company).
 * Otherwise multiple: two or more companies, or one that switching to single would have to approve or that is
 * suspended. A migration cannot write audit entries (SC1's guard), so it never approves a company; the operator's
 * audited switch on the Instance page does that.
 */
export function defaultModeFor(counted: readonly Doc<"companies">[]): { mode: InstanceMode; companyId?: Id<"companies"> } {
  if (counted.length === 0) return { mode: "single" };
  if (counted.length > 1) return { mode: "multiple" };
  const only = counted[0]!;
  if (!only.domainVerified && (only.status === "unreviewed" || only.status === "needs-info")) return { mode: "single" };
  if (only.domainVerified && only.status === "approved") return { mode: "single", companyId: only._id };
  return { mode: "multiple" };
}

/**
 * (IN1) Records the default mode where no setting exists (one batch, one row). A missing row still reads as
 * multiple, the safe fallback, for any deployment that has not run it. Idempotent: an existing row, or more than one,
 * is left alone.
 */
export const INSTANCE_DEFAULT_MODE_MIGRATION: Migration = {
  id: "2026-12-14-01-instance-default-mode",
  description: "IN1: record the instance company mode where none is set: single for an instance with no company or one that needs no approval, otherwise multiple.",
  async batch({ db }: { db: DatabaseWriter }, { dryRun }) {
    const rows = await db.query("instanceSettings").withIndex("by_creation_time").take(1);
    if (rows.length > 0) return { cursor: null, done: true, changed: 0 };
    const decided = defaultModeFor(await countedCompanies(db, 2));
    if (!dryRun) await db.insert("instanceSettings", { ...decided, updatedAt: Date.now() });
    return { cursor: null, done: true, changed: 1 };
  },
};
