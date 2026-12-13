import { sha256Hex } from "./sha256";

/**
 * Rules about the SET of approved evidence a candidate presents (spec 4b). These are pure helpers; the
 * adapters in later plans must call them inside the same transaction as the write they guard.
 */

/** The most approved receipts one candidate can have scored at a time. The candidate chooses which. */
export const MAX_APPROVED_RECEIPTS = 12;

/** Bounds for a job's "minimum usable receipts" setting. */
export const MIN_RECEIPTS_BOUNDS = { min: 1, max: 4 } as const;

export type CapacityResult = { ok: true } | { ok: false; reason: "cap_reached" | "duplicate_ids" };

/**
 * May `receiptId` be approved, given the candidate's currently approved receipt ids? Fails closed on a
 * corrupt list (duplicates, or already over the cap).
 */
export function checkApprovalCapacity(approvedIds: readonly string[], receiptId: string): CapacityResult {
  const distinct = new Set(approvedIds);
  if (distinct.size !== approvedIds.length) return { ok: false, reason: "duplicate_ids" };
  if (distinct.size > MAX_APPROVED_RECEIPTS) return { ok: false, reason: "cap_reached" };
  if (distinct.has(receiptId)) return { ok: true };
  return distinct.size < MAX_APPROVED_RECEIPTS ? { ok: true } : { ok: false, reason: "cap_reached" };
}

export type Sufficiency = "enough" | "not_enough";

function assertMinReceipts(min: number): void {
  if (!Number.isInteger(min) || min < MIN_RECEIPTS_BOUNDS.min || min > MIN_RECEIPTS_BOUNDS.max) {
    throw new Error("minimum receipts must be an integer from 1 to 4");
  }
}

/**
 * Is there enough usable evidence to judge a candidate against this job? This describes the evidence,
 * never the person: `not_enough` must only change which list a candidate is shown in, and a recruiter can
 * always open them.
 */
export function evidenceSufficiency(usableReceipts: number, minReceipts: number): Sufficiency {
  assertMinReceipts(minReceipts);
  if (!Number.isSafeInteger(usableReceipts) || usableReceipts < 0) {
    throw new Error("usable receipt count must be a non-negative integer");
  }
  return usableReceipts >= minReceipts ? "enough" : "not_enough";
}

/** Splits items into two lists. Every item appears in exactly one list, in its original order. */
export function groupBySufficiency<T extends { usableReceipts: number }>(
  items: readonly T[],
  minReceipts: number,
): { enough: T[]; notEnough: T[] } {
  assertMinReceipts(minReceipts);
  const enough: T[] = [];
  const notEnough: T[] = [];
  for (const item of items) {
    (evidenceSufficiency(item.usableReceipts, minReceipts) === "enough" ? enough : notEnough).push(item);
  }
  return { enough, notEnough };
}

/** Groups items by source, in first-seen order. Several items from one source are one source. */
export function groupBySource<T extends { sourceId: string }>(items: readonly T[]): { sourceId: string; items: T[] }[] {
  const bySource = new Map<string, T[]>();
  for (const item of items) {
    const list = bySource.get(item.sourceId);
    if (list) list.push(item);
    else bySource.set(item.sourceId, [item]);
  }
  return [...bySource].map(([sourceId, grouped]) => ({ sourceId, items: grouped }));
}

/**
 * The order candidates are listed in (spec 1a, 6). It depends only on the candidate ids and a seed that is
 * fixed for the recruiter's session: never on a score, an attribute of the person, or the order the
 * candidates were supplied in. Different seeds give different orders, so no one is favoured by position
 * across sessions. There is deliberately no function that orders candidates by score.
 */
export function neutralOrder(candidateIds: readonly string[], seed: string): string[] {
  if (typeof seed !== "string" || seed === "") throw new Error("a session seed is required");
  if (new Set(candidateIds).size !== candidateIds.length) throw new Error("duplicate candidate ids");
  const key = (id: string): string => sha256Hex(JSON.stringify([seed, id]));
  return [...candidateIds]
    .map((id) => ({ id, k: key(id) }))
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
    .map((x) => x.id);
}

export type HighlightReason = "set_score" | "weakens_score" | "newest";

export interface HighlightInput {
  receiptId: string;
  sourceId: string;
  evidenceDate: Date | null;
  /** Dimension ids whose score this receipt is the cited basis for. */
  setsScoreFor: readonly string[];
  /** Dimension ids whose score this receipt contradicts or weakens. */
  weakensScoreFor: readonly string[];
}

const REASON_ORDER: readonly HighlightReason[] = ["set_score", "weakens_score", "newest"];

/**
 * Highlights are chosen by rule, never by a model's taste: a receipt is highlighted only because it set a
 * score, weakens a score, or is the newest in a source that has at least two dated receipts. Receipts with
 * no reason are not in the result.
 */
export function selectHighlights(items: readonly HighlightInput[]): Map<string, HighlightReason[]> {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.receiptId)) throw new Error(`duplicate receipt id ${item.receiptId}`);
    seen.add(item.receiptId);
    if (item.evidenceDate !== null && Number.isNaN(item.evidenceDate.getTime())) {
      throw new Error(`invalid evidence date for ${item.receiptId}`);
    }
  }
  const newestTimeBySource = new Map<string, number>();
  for (const group of groupBySource(items)) {
    const times = group.items.flatMap((i) => (i.evidenceDate === null ? [] : [i.evidenceDate.getTime()]));
    if (times.length >= 2) newestTimeBySource.set(group.sourceId, Math.max(...times));
  }
  const out = new Map<string, HighlightReason[]>();
  for (const item of items) {
    const reasons = new Set<HighlightReason>();
    if (item.setsScoreFor.length > 0) reasons.add("set_score");
    if (item.weakensScoreFor.length > 0) reasons.add("weakens_score");
    const newest = newestTimeBySource.get(item.sourceId);
    if (item.evidenceDate !== null && newest !== undefined && item.evidenceDate.getTime() === newest) {
      reasons.add("newest");
    }
    if (reasons.size > 0) out.set(item.receiptId, REASON_ORDER.filter((r) => reasons.has(r)));
  }
  return out;
}
