import { sha256Hex } from "./sha256";

export const US_STATE_CODES = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "),
);

/**
 * Canonical ids of every locality that has its own rules and contains the point (a point can
 * sit in overlapping jurisdictions, e.g. a city and a county). `ids: []` means "resolved: in none".
 */
export type LocalityStatus = { status: "resolved"; ids: string[] } | { status: "unknown" };

export interface GeoPoint {
  country: string;
  state: string;
  localities: LocalityStatus;
}

/** `unresolved` and `conflicting` always deny. */
export type Location =
  | { resolution: "resolved"; points: GeoPoint[] }
  | { resolution: "unresolved" }
  | { resolution: "conflicting" };

export type LocationLabel = "candidate" | "job" | "nexus";
const ALL_LABELS: LocationLabel[] = ["candidate", "job", "nexus"];

/**
 * Counsel-versioned coverage. A state that is absent from `reviewedStates` is UNREVIEWED and
 * denies; a state mapped to `[]` was reviewed and has no localities with their own rules.
 */
export interface Applicability {
  version: string;
  reviewedStates: Record<string, string[]>;
}

export type Activity = "evaluate" | "display" | "reveal";

export type PrerequisiteSubject = "global" | "candidate" | "job" | "pair";

export interface RequiredPrerequisite {
  name: string;
  version: string;
  subject: PrerequisiteSubject;
  /** Only required for these activities (default: all). */
  activities?: Activity[];
  /**
   * Only required if the jurisdiction is touched through one of these locations (default: all).
   * Applicability is per obligation: two obligations of one jurisdiction can hinge on different facts.
   */
  triggeredBy?: LocationLabel[];
}

/** A jurisdiction counsel signed off. Being touched through ANY location requires the sign-off. */
export interface JurisdictionRules {
  version: string;
  prerequisites: RequiredPrerequisite[];
}

/**
 * Evidence about one prerequisite. For one (name, scopeKey, subject) the record with the highest
 * `revision` is authoritative: a later revocation or hold supersedes earlier satisfaction.
 */
export interface PrerequisiteEvidence {
  name: string;
  /** Jurisdiction key this evidence relates to: "US", "US-NY", "US-NY-NYC". */
  scopeKey: string;
  candidateId: string | null;
  jobId: string | null;
  version: string;
  /** Monotonic per (name, scopeKey, subject); supersession is by highest revision. */
  revision: number;
  satisfied: boolean;
  /** Waiting periods (e.g. a notice period) are expressed by a future `effectiveFrom`. */
  effectiveFrom: Date;
  expiresAt: Date | null;
}

export interface EligibilityInput {
  candidateId: string;
  jobId: string;
  activity: Activity;
  candidate: Location;
  job: Location;
  /** Where the employer has employees or operations (nexus). */
  employerNexus: Location;
  applicability: Applicability;
  /** Jurisdiction key -> rules, ONLY for jurisdictions counsel signed off. "US" is the federal baseline. */
  signedOff: Record<string, JurisdictionRules>;
  evidence: PrerequisiteEvidence[];
  now: Date;
}

/** A decision bound to one candidate, job and activity, with its next expiry. */
export interface EligibilityDecision {
  allowed: boolean;
  reasons: string[];
  candidateId: string;
  jobId: string;
  activity: Activity;
  /** Fingerprint of the applicability version and rule versions applied; null when denied. */
  rulesVersion: string | null;
  /** Earliest expiry among the authoritative evidence relied on; recompute by then. */
  nextExpiry: Date | null;
}

const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const validDate = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());

function subjectMatches(req: PrerequisiteSubject, ev: PrerequisiteEvidence, input: EligibilityInput): boolean {
  switch (req) {
    case "global":
      return ev.candidateId === null && ev.jobId === null;
    case "candidate":
      return ev.candidateId === input.candidateId && ev.jobId === null;
    case "job":
      return ev.jobId === input.jobId && ev.candidateId === null;
    case "pair":
      return ev.candidateId === input.candidateId && ev.jobId === input.jobId;
  }
}

function sameRecord(a: PrerequisiteEvidence, b: PrerequisiteEvidence): boolean {
  return (
    a.version === b.version &&
    a.satisfied === b.satisfied &&
    a.effectiveFrom.getTime() === b.effectiveFrom.getTime() &&
    (a.expiresAt?.getTime() ?? null) === (b.expiresAt?.getTime() ?? null)
  );
}

type Touched = Map<string, Set<LocationLabel>>;

function touch(touched: Touched, key: string, label: LocationLabel): void {
  if (!touched.has(key)) touched.set(key, new Set());
  touched.get(key)!.add(label);
}

function collect(label: LocationLabel, loc: Location, applic: Applicability, touched: Touched, reasons: string[]): void {
  if (loc.resolution !== "resolved") {
    reasons.push(`location_${loc.resolution}:${label}`);
    return;
  }
  if (loc.points.length === 0) {
    reasons.push(`location_empty:${label}`);
    return;
  }
  for (const p of loc.points) {
    if (p.country !== "US") {
      reasons.push(`non_us_location:${label}`);
      continue;
    }
    if (!US_STATE_CODES.has(p.state)) {
      reasons.push(`invalid_state:${label}`);
      continue;
    }
    if (!has(applic.reviewedStates, p.state)) {
      reasons.push(`coverage_unreviewed:US-${p.state}`);
      continue;
    }
    const known = applic.reviewedStates[p.state]!;
    touch(touched, `US-${p.state}`, label);
    if (p.localities.status === "unknown") {
      if (known.length > 0) reasons.push(`locality_unknown:US-${p.state}`);
      continue;
    }
    for (const id of p.localities.ids) {
      if (known.includes(id)) touch(touched, `US-${p.state}-${id}`, label);
      else reasons.push(`locality_invalid:US-${p.state}`);
    }
  }
}

/**
 * Compliance gate (spec 8.1a). Fails CLOSED. The federal baseline ("US") is always required,
 * plus every reviewed state and rule-bearing locality touched by the candidate, the job, or the
 * employer's nexus (each obligation may be limited by `triggeredBy` and `activities`). For each requirement the
 * authoritative (highest-revision) evidence must match the obligation version, be satisfied,
 * already effective (waiting periods) and unexpired.
 */
export function decideEligibility(input: EligibilityInput): EligibilityDecision {
  const base = { candidateId: input.candidateId, jobId: input.jobId, activity: input.activity };
  const deny = (reasons: string[]): EligibilityDecision => ({
    ...base,
    allowed: false,
    reasons: [...new Set(reasons)],
    rulesVersion: null,
    nextExpiry: null,
  });
  if (!validDate(input.now)) return deny(["invalid_now"]);

  const reasons: string[] = [];
  const touched: Touched = new Map([["US", new Set<LocationLabel>(ALL_LABELS)]]);
  collect("candidate", input.candidate, input.applicability, touched, reasons);
  collect("job", input.job, input.applicability, touched, reasons);
  collect("nexus", input.employerNexus, input.applicability, touched, reasons);

  const applied: [string, string][] = [];
  const expiries: Date[] = [];
  for (const key of [...touched.keys()].sort()) {
    const rules = has(input.signedOff, key) ? input.signedOff[key] : undefined;
    if (!rules) {
      reasons.push(`jurisdiction_not_signed_off:${key}`);
      continue;
    }
    const touchedVia = touched.get(key)!;
    applied.push([key, rules.version]);
    for (const req of rules.prerequisites) {
      if (req.activities && !req.activities.includes(input.activity)) continue;
      if (req.triggeredBy && !req.triggeredBy.some((t) => touchedVia.has(t))) continue;
      const tag = `${req.name}@${key}`;
      const matching = input.evidence.filter(
        (ev) => ev.name === req.name && ev.scopeKey === key && subjectMatches(req.subject, ev, input),
      );
      if (matching.length === 0) {
        reasons.push(`prerequisite_missing:${tag}`);
        continue;
      }
      if (matching.some((ev) => !Number.isSafeInteger(ev.revision) || ev.revision < 0)) {
        reasons.push(`prerequisite_invalid_revision:${tag}`);
        continue;
      }
      if (matching.some((ev) => !validDate(ev.effectiveFrom) || (ev.expiresAt !== null && !validDate(ev.expiresAt)))) {
        reasons.push(`prerequisite_invalid_timestamp:${tag}`);
        continue;
      }
      const top = Math.max(...matching.map((ev) => ev.revision));
      const authoritative = matching.filter((ev) => ev.revision === top);
      if (authoritative.some((ev) => !sameRecord(ev, authoritative[0]!))) {
        reasons.push(`prerequisite_conflicting_records:${tag}`);
        continue;
      }
      const ev = authoritative[0]!;
      if (ev.version !== req.version) reasons.push(`prerequisite_version_mismatch:${tag}`);
      else if (!ev.satisfied) reasons.push(`prerequisite_unsatisfied:${tag}`);
      else if (ev.effectiveFrom > input.now) reasons.push(`prerequisite_not_yet_effective:${tag}`);
      else if (ev.expiresAt !== null && ev.expiresAt <= input.now) reasons.push(`prerequisite_expired:${tag}`);
      else if (ev.expiresAt !== null) expiries.push(ev.expiresAt);
    }
  }

  if (reasons.length > 0) return deny(reasons);
  const rulesVersion = sha256Hex(
    // JSON keeps every version string intact and distinct from its neighbours, whatever characters it contains.
    JSON.stringify([input.applicability.version, applied]),
  ).slice(0, 16);
  const nextExpiry = expiries.length ? new Date(Math.min(...expiries.map((d) => d.getTime()))) : null;
  return { ...base, allowed: true, reasons: [], rulesVersion, nextExpiry };
}
