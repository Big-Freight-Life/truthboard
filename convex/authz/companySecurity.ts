import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { PolicyGap } from "./accountSecurityTypes";
import type { Capability } from "./contract";

type Settings = Capability<"employer.companySettings">;

export type SecurityPolicyView = { requireTwoStep: boolean; sessionHours: number; domainOnly: boolean };
export type SecurityView = {
  policy: SecurityPolicyView;
  domain: string | null;
  domainVerified: boolean;
  gaps: { email: string | null; name: string | null; role: "admin" | "recruiter" | "hiring_manager"; gaps: PolicyGap[] }[];
};

export type CompanyExport = {
  exportedAt: number;
  company: { name: string; domain: string | null; website: string | null; status: string; domainVerified: boolean };
  jobs: {
    id: Id<"jobs">;
    title: string;
    status: string;
    closedAt: number | null;
    requirements: { name: string; description: string; core: boolean; weight: number | null }[];
    revealedCandidates: { name: string | null; linkedIn: string | null; revealedAt: number }[];
  }[];
  team: { email: string | null; name: string | null; role: string; status: string }[];
  auditLog: { at: number; area: string; action: string; by: string | null; changes: { field: string; from: string; to: string }[] }[];
  resultsTotals: { jobs: number; published: number; closed: number; revealed: number };
  settings: { securityPolicy: SecurityPolicyView; approvals: unknown; defaults: unknown; templates: unknown };
  excluded: { what: string; why: string }[];
  truncated: { jobs: boolean; team: boolean; auditLog: boolean };
};

export type ClosureView = {
  status: "none" | "scheduled" | "cancelled" | "closed";
  requestedAt: number | null;
  requestedBy: string | null;
  effectiveAt: number | null;
  closedAt: number | null;
  jobsClosed: number | null;
  lastExportAt: number | null;
  lastExportBy: string | null;
  companyName: string;
};

export type SecurityPolicyInput = SecurityPolicyView;

const notYet = (): never => {
  throw new Error("not implemented");
};

export async function readSecurity(_ctx: QueryCtx, _capability: Settings): Promise<SecurityView> {
  return notYet();
}
export async function saveSecurityPolicy(_ctx: MutationCtx, _capability: Settings, _input: SecurityPolicyInput): Promise<void> {
  return notYet();
}
export async function exportCompany(_ctx: MutationCtx, _capability: Settings): Promise<CompanyExport> {
  return notYet();
}
export async function readClosure(_ctx: QueryCtx, _capability: Settings): Promise<ClosureView> {
  return notYet();
}
export async function scheduleClosure(_ctx: MutationCtx, _capability: Settings, _typedName: string): Promise<void> {
  return notYet();
}
export async function cancelClosure(_ctx: MutationCtx, _capability: Settings): Promise<void> {
  return notYet();
}
