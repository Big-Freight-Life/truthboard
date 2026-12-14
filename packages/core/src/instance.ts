/**
 * Instance and company mode, incidents (build plan IN1; prototype instance.js and fulfil.js). Pure rules: the
 * authorization layer applies them on the server, and the web app shows their reasons.
 *
 * - Single company: one organization hires on this Truthboard. The company is approved once its domain is verified,
 *   with no operator review; once a company has verified its domain no other company can be set up or verified here.
 * - Multiple companies: each organization is approved by the operator before it can read evidence (S5's review).
 */
import { visibleText } from "./consent";

export const INSTANCE_MODES = Object.freeze(["single", "multiple"] as const);
export type InstanceModeName = (typeof INSTANCE_MODES)[number];

/** The operator-facing labels and descriptions (instance.js `INSTANCE_MODES`). */
export const INSTANCE_MODE_COPY: Readonly<Record<InstanceModeName, readonly [string, string]>> = Object.freeze({
  single: Object.freeze(["Single company", "One organization hires here."] as const),
  multiple: Object.freeze(["Multiple companies", "Several organizations, each approved by the operator before it can publish."] as const),
});

/** The usual choice for a new instance (instance.js `INSTANCE_DEFAULT_MODE`). A label only: an instance with no recorded mode is `multiple` until the operator chooses. */
export const SUGGESTED_INSTANCE_MODE: InstanceModeName = "single";

/** The statuses a company has (spec 6b, S5). */
export type CompanyStatusName = "unreviewed" | "approved" | "rejected" | "needs-info" | "suspended";

/** Why the instance can't be switched to single company now. */
export type SingleModeBlock = "too_many_companies" | "company_suspended" | "company_rejected";

/**
 * Whether the instance can become single company (instance.js `setInstanceMode`): one company or none, and that one
 * neither suspended nor rejected, because switching approves it by the same rule as setup. Switching never removes a
 * company. `companies` are the open companies on the instance (a closed company no longer counts: AC1 adds closing).
 */
export function singleModeBlock(companies: readonly { status: CompanyStatusName }[]): SingleModeBlock | null {
  if (companies.length > 1) return "too_many_companies";
  const only = companies[0];
  if (only?.status === "suspended") return "company_suspended";
  if (only?.status === "rejected") return "company_rejected";
  return null;
}

/**
 * Whether a company is approved automatically (instance.js `instAutoApprove`): a single-company instance, a verified
 * domain, and a company waiting for approval (never one that is suspended or rejected, which single mode refuses).
 */
export function approvesAutomatically(mode: InstanceModeName, company: { domainVerified: boolean; status: CompanyStatusName }): boolean {
  return mode === "single" && company.domainVerified && (company.status === "unreviewed" || company.status === "needs-info");
}

export const MAX_INSTANCE_NAME = 60;

/** The instance name: empty clears it; otherwise visible text of at most 60 characters. Returns the name, or a problem. */
export function instanceName(value: string | null | undefined): { name: string | null } | { problem: "instance_name_too_long" } {
  const name = visibleText(value ?? "");
  if (!name) return { name: null };
  if ([...name].length > MAX_INSTANCE_NAME) return { problem: "instance_name_too_long" };
  return { name };
}

/** What an incident can affect: the status page's parts (legal.js `STATUS_PARTS`), stored by key. */
export const STATUS_PARTS = Object.freeze([
  ["web_app", "Web app"],
  ["sign_in", "Sign-in"],
  ["evidence_processing", "Evidence processing"],
  ["ai_ratings", "AI ratings"],
  ["email", "Email"],
] as const);
export type StatusPart = (typeof STATUS_PARTS)[number][0];
const PART_KEYS: ReadonlySet<string> = new Set(STATUS_PARTS.map(([key]) => key));

/** An incident's state (fulfil.js `INC_STATES`). A new incident is investigating or identified; resolving is its own step. */
export const INCIDENT_STATES = Object.freeze([
  ["investigating", "Investigating"],
  ["identified", "Identified"],
  ["resolved", "Resolved"],
] as const);
export type IncidentState = (typeof INCIDENT_STATES)[number][0];

export const MAX_INCIDENT_TITLE = 120;
export const MAX_INCIDENT_DETAIL = 600;

export type IncidentInput = { title: string; part: string; state: string; detail?: string };
export type IncidentProblem = "incident_title_required" | "incident_title_too_long" | "incident_part_invalid" | "incident_state_invalid" | "incident_detail_too_long";

/** A new incident (fulfil.js `postIncident`): its cleaned fields, or the first problem. */
export function incident(input: IncidentInput): { title: string; part: StatusPart; state: "investigating" | "identified"; detail: string | null } | { problem: IncidentProblem } {
  const title = visibleText(input.title);
  if (!title) return { problem: "incident_title_required" };
  if ([...title].length > MAX_INCIDENT_TITLE) return { problem: "incident_title_too_long" };
  if (!PART_KEYS.has(input.part)) return { problem: "incident_part_invalid" };
  if (input.state !== "investigating" && input.state !== "identified") return { problem: "incident_state_invalid" };
  const detail = visibleText(input.detail ?? "");
  if ([...detail].length > MAX_INCIDENT_DETAIL) return { problem: "incident_detail_too_long" };
  return { title, part: input.part as StatusPart, state: input.state, detail: detail || null };
}
