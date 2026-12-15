import type { TemplateKind } from "@truthboard/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Capability, CompanyRole } from "./contract";
import type { Right, RightName } from "./rights";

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

/** The Settings page: an Admin's settings, a member who isn't an Admin (refused), or no company at all. */
export async function settingsHome(ctx: QueryCtx): Promise<SettingsHome> {
  void ctx;
  throw new Error("not implemented");
}

export async function readSettings(ctx: QueryCtx, capability: Settings): Promise<SettingsView> {
  void ctx;
  void capability;
  throw new Error("not implemented");
}

/** Job-request approver and second OK, as one form; each changed setting is one audit entry. */
export async function saveApprovals(ctx: MutationCtx, capability: Settings, input: ApprovalsInput): Promise<void> {
  void ctx;
  void capability;
  void input;
  throw new Error("not implemented");
}

export async function saveTemplate(ctx: MutationCtx, capability: Settings, kind: string, input: TemplateInput): Promise<void> {
  void ctx;
  void capability;
  void kind;
  void input;
  throw new Error("not implemented");
}

export async function resetTemplate(ctx: MutationCtx, capability: Settings, kind: string): Promise<void> {
  void ctx;
  void capability;
  void kind;
  throw new Error("not implemented");
}

export async function saveDefaults(ctx: MutationCtx, capability: Settings, input: DefaultsInput): Promise<void> {
  void ctx;
  void capability;
  void input;
  throw new Error("not implemented");
}

export function readRolesMatrix(capability: Settings): RolesMatrix {
  void capability;
  throw new Error("not implemented");
}

export async function readCompanyAudit(ctx: QueryCtx, capability: Settings): Promise<CompanyAuditView[]> {
  void ctx;
  void capability;
  throw new Error("not implemented");
}

/**
 * Adds one entry to the company's audit log, inside the caller's mutation. Called by the settings writers here and by
 * the company, team, domain and operator writers (companies.ts, operatorCompanies.ts), always next to their auditLog
 * entry. Callers pass only what changed: a save that changes nothing doesn't call it.
 */
export async function appendCompanyAudit(ctx: MutationCtx, entry: CompanyAuditEntry): Promise<void> {
  void ctx;
  void entry;
  throw new Error("not implemented");
}
