/**
 * Instance and company mode, incidents (build plan IN1; prototype instance.js and fulfil.js). Pure rules: the
 * authorization layer applies them on the server, and the web app shows their reasons.
 *
 * - Single company: one organization hires on this Truthboard. The company is approved once its domain is verified,
 *   with no operator review. While any company counts (any but a rejected one), no other company can be set up.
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

/** The usual choice for a new instance (instance.js `INSTANCE_DEFAULT_MODE`). An instance with no recorded mode reads as `multiple`, the safe fallback; IN1's default-mode migration records single for a new instance. */
export const SUGGESTED_INSTANCE_MODE: InstanceModeName = "single";

/** The statuses a company has (spec 6b, S5). */
export type CompanyStatusName = "unreviewed" | "approved" | "rejected" | "needs-info" | "suspended" | "closed";

/** Why the instance can't be switched to single company now. */
export type SingleModeBlock = "too_many_companies" | "company_suspended";

/** A rejected company holds nothing on the instance: it never counts toward single-company setup or the switch. */
export const countsOnInstance = (company: { status: CompanyStatusName }) => company.status !== "rejected" && company.status !== "closed";

/**
 * Whether the instance can become single company (instance.js `setInstanceMode`): one company or none that counts
 * (rejected ones never do), and that one not suspended, because switching approves it by the same rule as setup.
 * Switching never removes a company. TODO(AC1): a closed company will stop counting once AC1 adds closing.
 */
export function singleModeBlock(companies: readonly { status: CompanyStatusName }[]): SingleModeBlock | null {
  const counted = companies.filter(countsOnInstance);
  if (counted.length > 1) return "too_many_companies";
  if (counted[0]?.status === "suspended") return "company_suspended";
  return null;
}

/**
 * Whether a company is approved automatically (instance.js `instAutoApprove`): a single-company instance, a verified
 * domain, and a company waiting for approval (never one that is suspended or rejected). `needs-info` qualifies on
 * purpose: a single-company instance has no operator review, so a question asked while the instance was multiple
 * has no one left to answer it, and the company is approved by the same rule as setup.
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
