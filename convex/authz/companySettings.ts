import {
  DEFAULT_MIN_SAMPLES,
  DEFAULT_TIME_ZONE,
  TEMPLATES,
  TEMPLATE_KINDS,
  defaultsProblem,
  normalizeTemplate,
  templateProblem,
  type TemplateKind,
} from "@truthboard/core";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { COMPANY_ROLES, type Capability, type CompanyRole } from "./contract";
import { requireActor, requireCapability } from "./guards";
import { authorize } from "./index";
import { appendAudit } from "./logs";
import { RIGHT_NAMES, rightsFor, type Right, type RightName } from "./rights";
import { activeMembership } from "./workspace";

/**
 * E1: company settings (spec 6h; prototype settings.js). Admin only: every reader and writer here takes an
 * `employer.companySettings` capability, which `authorize` gives only to an active Admin of the company, and checks it
 * first (`requireCapability`, `requireActor`). The company comes from the capability, never from the browser.
 *
 * Nothing here can loosen a candidate privacy rule: approvals only add a check, templates keep their required lines
 * (they live in code, see @truthboard/core `composeEmail`), defaults are bounded, and every change is audited in the
 * company's own audit log (`companyAudit`) and the hash-chained `auditLog`. A save that changes nothing writes nothing.
 * No candidate-side reader reads `companySettings` or `companyAudit`.
 */
type Settings = Capability<"employer.companySettings">;

/** The approvals form: "any" (any active Admin) or the membership id of one active Admin; and the second-OK switch. */
export type ApprovalsInput = { approver: string; secondOk: boolean };
export type TemplateInput = { subject: string; intro: string };
export type DefaultsInput = { minSamples: number; timeZone: string };

export type ApproverView =
  | { kind: "any" }
  /** `active` false: the named Admin left or changed role, so any active Admin approves until another is chosen. */
  | { kind: "named"; membershipId: Id<"memberships">; email: string | null; active: boolean };

export type SettingsView = {
  companyId: Id<"companies">;
  /** For the template preview's {company}. */
  companyName: string;
  approvals: {
    approver: ApproverView;
    /** Active Admins who can be named. */
    admins: { membershipId: Id<"memberships">; email: string | null; you: boolean }[];
    secondOk: boolean;
    /** Active Admins and Recruiters: a second OK needs at least two. */
    revealers: number;
  };
  templates: Record<TemplateKind, { subject: string; intro: string; saved: boolean }>;
  defaults: { minSamples: number; timeZone: string };
};

/** The read-only roles matrix (spec 6b, 6h): generated from Z1's `rightsFor`, one row per right. */
export type RolesMatrix = { roles: CompanyRole[]; rows: { right: RightName; values: Record<CompanyRole, Right> }[] };

export type CompanyAuditArea = Doc<"companyAudit">["area"];
export type CompanyAuditChange = { field: string; from: string; to: string };
export type CompanyAuditEntry = { companyId: Id<"companies">; actorId?: Id<"users">; area: CompanyAuditArea; action: string; changes?: CompanyAuditChange[] };

export type CompanyAuditView = {
  id: Id<"companyAudit">;
  at: number;
  /** A member (their work email, if known), or Truthboard (an operator or the system). */
  actor: { kind: "member"; email: string | null; you: boolean } | { kind: "truthboard" };
  area: CompanyAuditArea;
  action: string;
  changes: CompanyAuditChange[];
};

/** The newest entries the Audit log tab shows. */
export const COMPANY_AUDIT_SHOWN = 200;

export type SettingsHome = { state: "admin"; settings: SettingsView } | { state: "not_admin" } | { state: "forbidden" };

const fail = (code: string): never => {
  throw new ConvexError(code);
};

function settingsCompany(capability: Settings): { actorId: Id<"users">; companyId: Id<"companies"> } {
  const checked = requireCapability(capability, "employer.companySettings", {});
  return { actorId: requireActor(checked).userId, companyId: checked.companyId };
}

const settingsRow = (ctx: QueryCtx, companyId: Id<"companies">) =>
  ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", companyId)).first();

/** The company's settings row, created on the first change (a company with no row has every default). */
async function writableRow(ctx: MutationCtx, companyId: Id<"companies">): Promise<Doc<"companySettings">> {
  const existing = await settingsRow(ctx, companyId);
  if (existing) return existing;
  const id = await ctx.db.insert("companySettings", { companyId });
  return (await ctx.db.get(id))!;
}

const companyMembers = (ctx: QueryCtx, companyId: Id<"companies">) =>
  ctx.db.query("memberships").withIndex("by_company_user", (q) => q.eq("companyId", companyId)).collect();

const isActiveAdmin = (m: Doc<"memberships">) => m.status === "active" && m.role === "admin";
/** People who can reveal: active Admins and Recruiters (spec 6b). */
const isRevealer = (m: Doc<"memberships">) => m.status === "active" && (m.role === "admin" || m.role === "recruiter");

const isTemplateKind = (kind: string): kind is TemplateKind => (TEMPLATE_KINDS as readonly string[]).includes(kind);

/** The Settings page: an Admin's settings, a member who isn't an Admin (refused), or no company at all. */
export async function settingsHome(ctx: QueryCtx): Promise<SettingsHome> {
  const self = await authorize(ctx, { op: "self.account" });
  if (!self.allowed || self.capability.actor.role !== "recruiter") return { state: "forbidden" };
  const membership = await activeMembership(ctx, self.capability.actor.userId);
  if (!membership) return { state: "forbidden" };
  const settings = await authorize(ctx, { op: "employer.companySettings", companyId: membership.companyId });
  if (settings.allowed) return { state: "admin", settings: await readSettings(ctx, settings.capability) };
  return membership.role === "admin" || membership.role === "recruiter" || membership.role === "hiring_manager" ? { state: "not_admin" } : { state: "forbidden" };
}

export async function readSettings(ctx: QueryCtx, capability: Settings): Promise<SettingsView> {
  const { actorId, companyId } = settingsCompany(capability);
  const row = await settingsRow(ctx, companyId);
  const company = await ctx.db.get(companyId);
  const members = await companyMembers(ctx, companyId);
  const named = row?.jobRequestApproverId ? members.find((m) => m.userId === row.jobRequestApproverId) : undefined;
  const approver: ApproverView = named
    ? { kind: "named", membershipId: named._id, email: named.email ?? null, active: isActiveAdmin(named) }
    : { kind: "any" };
  const templates = {} as SettingsView["templates"];
  for (const kind of TEMPLATE_KINDS) {
    const saved = row?.templates?.[kind];
    templates[kind] = { subject: saved?.subject ?? TEMPLATES[kind].subject, intro: saved?.intro ?? TEMPLATES[kind].intro, saved: saved !== undefined };
  }
  return {
    companyId,
    companyName: company?.name ?? "",
    approvals: {
      approver,
      admins: members.filter(isActiveAdmin).map((m) => ({ membershipId: m._id, email: m.email ?? null, you: m.userId === actorId })),
      secondOk: row?.secondRevealOk === true,
      revealers: members.filter(isRevealer).length,
    },
    templates,
    defaults: { minSamples: row?.defaultMinSamples ?? DEFAULT_MIN_SAMPLES, timeZone: row?.timeZone ?? DEFAULT_TIME_ZONE },
  };
}

/** Records one change in both logs: the company's own (shown to its Admins) and the hash-chained auditLog. */
async function audited(ctx: MutationCtx, actorId: Id<"users">, entry: Omit<CompanyAuditEntry, "actorId">): Promise<void> {
  await appendCompanyAudit(ctx, { ...entry, actorId });
  await appendAudit(ctx, { actorId, action: `settings.${entry.action}`, targetKind: "company", targetId: entry.companyId });
}

/** Job-request approver and second OK, as one form; each changed setting is one audit entry. */
export async function saveApprovals(ctx: MutationCtx, capability: Settings, input: ApprovalsInput): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const members = await companyMembers(ctx, companyId);
  let approverId: Id<"users"> | undefined;
  if (input.approver !== "any") {
    const chosen = members.find((m) => m._id === input.approver);
    if (!chosen || !isActiveAdmin(chosen)) fail("approver_invalid");
    approverId = chosen!.userId;
  }
  const secondOk = input.secondOk === true;
  const row = await settingsRow(ctx, companyId);
  const was = { approverId: row?.jobRequestApproverId, secondOk: row?.secondRevealOk === true };
  if (secondOk && !was.secondOk && members.filter(isRevealer).length < 2) fail("second_ok_needs_two");
  const approverChanged = approverId !== was.approverId;
  const secondOkChanged = secondOk !== was.secondOk;
  if (!approverChanged && !secondOkChanged) return;
  const target = await writableRow(ctx, companyId);
  if (approverChanged) {
    await ctx.db.patch(target._id, { jobRequestApproverId: approverId });
    const label = (userId: Id<"users"> | undefined) => (userId ? members.find((m) => m.userId === userId)?.email ?? "a former teammate" : "any");
    await audited(ctx, actorId, { companyId, area: "approvals", action: approverId ? "approver.named" : "approver.any", changes: [{ field: "jobRequestApprover", from: label(was.approverId), to: label(approverId) }] });
  }
  if (secondOkChanged) {
    await ctx.db.patch(target._id, { secondRevealOk: secondOk });
    await audited(ctx, actorId, { companyId, area: "approvals", action: secondOk ? "secondOk.on" : "secondOk.off", changes: [{ field: "secondOk", from: String(was.secondOk), to: String(secondOk) }] });
  }
}

export async function saveTemplate(ctx: MutationCtx, capability: Settings, kind: string, input: TemplateInput): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  if (!isTemplateKind(kind)) return fail("template_kind_invalid");
  const text = normalizeTemplate(input);
  const problem = templateProblem(text);
  if (problem) fail(problem);
  const row = await settingsRow(ctx, companyId);
  const current = row?.templates?.[kind] ?? { subject: TEMPLATES[kind].subject, intro: TEMPLATES[kind].intro };
  const changes = (["subject", "intro"] as const)
    .filter((field) => text[field] !== current[field])
    .map((field) => ({ field: `${kind}.${field}`, from: current[field], to: text[field] }));
  if (changes.length === 0) return;
  const target = await writableRow(ctx, companyId);
  // Only the subject and intro are stored: the required lines live in code and are added on every send.
  await ctx.db.patch(target._id, { templates: { ...target.templates, [kind]: { subject: text.subject, intro: text.intro } } });
  await audited(ctx, actorId, { companyId, area: "templates", action: "template.saved", changes });
}

export async function resetTemplate(ctx: MutationCtx, capability: Settings, kind: string): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  if (!isTemplateKind(kind)) return fail("template_kind_invalid");
  const row = await settingsRow(ctx, companyId);
  const saved = row?.templates?.[kind];
  if (!row || !saved) return;
  const rest = { ...row.templates };
  delete rest[kind];
  await ctx.db.patch(row._id, { templates: rest });
  await audited(ctx, actorId, { companyId, area: "templates", action: "template.reset", changes: [{ field: `${kind}.subject`, from: saved.subject, to: TEMPLATES[kind].subject }] });
}

export async function saveDefaults(ctx: MutationCtx, capability: Settings, input: DefaultsInput): Promise<void> {
  const { actorId, companyId } = settingsCompany(capability);
  const problem = defaultsProblem(input);
  if (problem) fail(problem);
  const row = await settingsRow(ctx, companyId);
  const was = { minSamples: row?.defaultMinSamples ?? DEFAULT_MIN_SAMPLES, timeZone: row?.timeZone ?? DEFAULT_TIME_ZONE };
  const changes = [
    ...(input.minSamples !== was.minSamples ? [{ field: "minSamples", from: String(was.minSamples), to: String(input.minSamples) }] : []),
    ...(input.timeZone !== was.timeZone ? [{ field: "timeZone", from: was.timeZone, to: input.timeZone }] : []),
  ];
  if (changes.length === 0) return;
  const target = await writableRow(ctx, companyId);
  await ctx.db.patch(target._id, { defaultMinSamples: input.minSamples, timeZone: input.timeZone });
  await audited(ctx, actorId, { companyId, area: "defaults", action: "defaults.changed", changes });
}

export function readRolesMatrix(capability: Settings): RolesMatrix {
  settingsCompany(capability);
  const roles = [...COMPANY_ROLES];
  return {
    roles,
    rows: RIGHT_NAMES.map((right) => ({ right, values: Object.fromEntries(roles.map((role) => [role, rightsFor(role)[right]])) as Record<CompanyRole, Right> })),
  };
}

export async function readCompanyAudit(ctx: QueryCtx, capability: Settings): Promise<CompanyAuditView[]> {
  const { actorId, companyId } = settingsCompany(capability);
  const rows = await ctx.db.query("companyAudit").withIndex("by_company", (q) => q.eq("companyId", companyId)).order("desc").take(200);
  const members = await companyMembers(ctx, companyId);
  return rows.map((row) => {
    const member = row.actorId ? members.find((m) => m.userId === row.actorId) : undefined;
    return {
      id: row._id,
      at: row.at,
      actor: row.actorId ? { kind: "member" as const, email: member?.email ?? null, you: row.actorId === actorId } : { kind: "truthboard" as const },
      area: row.area,
      action: row.action,
      changes: row.changes ?? [],
    };
  });
}

/**
 * Adds one entry to the company's audit log, inside the caller's mutation. Called by the settings writers here and by
 * the company, team, domain and operator writers (companies.ts, operatorCompanies.ts), always next to their auditLog
 * entry. Callers pass only what changed: a save that changes nothing doesn't call it.
 */
export async function appendCompanyAudit(ctx: MutationCtx, entry: CompanyAuditEntry): Promise<void> {
  await ctx.db.insert("companyAudit", {
    companyId: entry.companyId,
    at: Date.now(),
    ...(entry.actorId ? { actorId: entry.actorId } : {}),
    area: entry.area,
    action: entry.action,
    ...(entry.changes && entry.changes.length > 0 ? { changes: entry.changes } : {}),
  });
}
