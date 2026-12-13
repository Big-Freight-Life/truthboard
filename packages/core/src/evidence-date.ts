export type DateKind = "source_work" | "publication" | "self_reported";

export interface DateCandidate {
  kind: DateKind;
  date: Date;
}

export type RejectionReason = "invalid" | "future" | "after_publication";

function assertValidDate(d: Date, label: string): void {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) throw new Error(`invalid ${label}`);
}

function assertArray(value: unknown, label: string): void {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array`);
}

const DATE_KINDS: readonly DateKind[] = ["source_work", "publication", "self_reported"];
const SUPPORT_MODES: readonly string[] = ["independent", "joint"];

/** A non-null evidence date must be valid and not later than now (spec 4: future dates are rejected). */
function assertUsableEvidenceDate(date: Date, now: Date): void {
  assertValidDate(date, "evidence date");
  if (date.getTime() > now.getTime()) throw new Error("evidence date is in the future");
}

export interface ResolvedDate {
  /** Effective work date, or null when missing (treated as the oldest band). */
  date: Date | null;
  rejected: { candidate: DateCandidate; reason: RejectionReason }[];
  missing: boolean;
}

/**
 * Spec 4 evidence date contract. The effective date is the EARLIEST non-rejected
 * candidate. Publication dates are an upper bound for work dates: a work date
 * later than the earliest publication is rejected. Future dates are rejected.
 */
export function resolveWorkDate(candidates: DateCandidate[], now: Date): ResolvedDate {
  assertValidDate(now, "now");
  assertArray(candidates, "candidates");
  const rejected: ResolvedDate["rejected"] = [];
  const valid: DateCandidate[] = [];
  for (const c of candidates) {
    // Structurally malformed input is a caller bug and throws. A real Date that does not parse is recorded as rejected.
    if (c === null || typeof c !== "object" || !(c.date instanceof Date) || !DATE_KINDS.includes(c.kind)) {
      throw new Error("invalid date candidate");
    }
    if (Number.isNaN(c.date.getTime())) rejected.push({ candidate: c, reason: "invalid" });
    else if (c.date.getTime() > now.getTime()) rejected.push({ candidate: c, reason: "future" });
    else valid.push(c);
  }
  const pubTimes = valid.filter((c) => c.kind === "publication").map((c) => c.date.getTime());
  const upper = pubTimes.length ? Math.min(...pubTimes) : undefined;
  const remaining: DateCandidate[] = [];
  for (const c of valid) {
    if (c.kind !== "publication" && upper !== undefined && c.date.getTime() > upper) {
      rejected.push({ candidate: c, reason: "after_publication" });
    } else {
      remaining.push(c);
    }
  }
  if (remaining.length === 0) return { date: null, rejected, missing: true };
  const earliest = Math.min(...remaining.map((c) => c.date.getTime()));
  return { date: new Date(earliest), rejected, missing: false };
}

/**
 * Add calendar months in UTC, clamping the day (Jan 31 + 1 month = Feb 28/29).
 * Uses setUTC* only: Date.UTC remaps years 0-99 to 1900-1999.
 */
export function addMonthsUTC(date: Date, months: number): Date {
  assertValidDate(date, "date");
  if (!Number.isSafeInteger(months)) throw new Error("months must be a safe integer");
  const day = date.getUTCDate();
  const r = new Date(date.getTime());
  r.setUTCDate(1);
  r.setUTCMonth(date.getUTCMonth() + months);
  if (Number.isNaN(r.getTime())) throw new Error("date out of range");
  const lastDay = new Date(r.getTime());
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  r.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  assertValidDate(r, "result");
  return r;
}

export type RecencyBand = "0-6" | "6-12" | "12-24" | "24+";

/** Missing date counts as the oldest band (spec 4). */
export function recencyBand(date: Date | null, now: Date): RecencyBand {
  assertValidDate(now, "now");
  if (date === null) return "24+";
  assertUsableEvidenceDate(date, now);
  if (now < addMonthsUTC(date, 6)) return "0-6";
  if (now < addMonthsUTC(date, 12)) return "6-12";
  if (now < addMonthsUTC(date, 24)) return "12-24";
  return "24+";
}

/** The next moment this date changes band, or null if already in the oldest band. */
export function nextBoundary(date: Date | null, now: Date): Date | null {
  assertValidDate(now, "now");
  if (date === null) return null;
  assertUsableEvidenceDate(date, now);
  for (const months of [6, 12, 24]) {
    const boundary = addMonthsUTC(date, months);
    if (boundary > now) return boundary;
  }
  return null;
}

export type SupportMode = "independent" | "joint";

/**
 * Receipt dating by support mode (spec 4).
 * independent: latest date among independently sufficient excerpts (null if none dated).
 * joint: oldest date among the necessary excerpts; any missing date makes it missing.
 */
export function receiptDate(mode: SupportMode, excerptDates: (Date | null)[], now: Date): Date | null {
  assertValidDate(now, "now");
  if (!SUPPORT_MODES.includes(mode)) throw new Error("invalid support mode");
  assertArray(excerptDates, "excerpt dates");
  // Every non-null excerpt date must be valid and not in the future, before any aggregation or early return.
  for (const d of excerptDates) if (d !== null) assertUsableEvidenceDate(d, now);
  if (excerptDates.length === 0) return null;
  if (mode === "independent") {
    const dated = excerptDates.filter((d): d is Date => d !== null);
    if (dated.length === 0) return null;
    return new Date(Math.max(...dated.map((d) => d.getTime())));
  }
  if (excerptDates.some((d) => d === null)) return null;
  return new Date(Math.min(...(excerptDates as Date[]).map((d) => d.getTime())));
}

/**
 * valid_until across the whole approved input set: the earliest upcoming band
 * boundary, or null when no boundary lies ahead (time alone never invalidates).
 */
export function validUntil(receiptDates: (Date | null)[], now: Date): Date | null {
  assertValidDate(now, "now");
  assertArray(receiptDates, "receipt dates");
  // A for-of loop visits holes in a sparse array (as undefined, which nextBoundary rejects); map would skip them.
  const boundaries: Date[] = [];
  for (const d of receiptDates) {
    const b = nextBoundary(d, now);
    if (b !== null) boundaries.push(b);
  }
  if (boundaries.length === 0) return null;
  return new Date(Math.min(...boundaries.map((b) => b.getTime())));
}
