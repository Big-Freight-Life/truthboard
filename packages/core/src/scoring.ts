export type DimensionKind = "core" | "custom";

export interface Dimension {
  id: string;
  kind: DimensionKind;
}

export const CORE_DIMENSION_IDS = [
  "ai_tool_depth",
  "shipped_work",
  "ai_judgment",
  "recency",
] as const;

export const CORE_DIMENSIONS: readonly Dimension[] = Object.freeze(
  CORE_DIMENSION_IDS.map((id) => Object.freeze({ id, kind: "core" as const })),
);

/** Weight bounds from spec 7.2. */
export const BOUNDS = {
  core: { min: 0.1, max: 0.5 },
  custom: { min: 0.05, max: 0.2 },
  customTotalMax: 0.3,
} as const;

/** Company-defined dimension ids are namespaced, so they can never collide with core ids or object internals. */
const CUSTOM_ID = /^custom_[a-z0-9_]{1,32}$/;

export interface CustomDimension {
  id: string;
}

export type NormalizeResult =
  | { ok: true; weights: Record<string, number>; adjusted: boolean }
  | { ok: false; reason: string };

export type DimensionSetResult = { ok: true; dims: Dimension[] } | { ok: false; reason: string };

/**
 * The only way to obtain a dimension set: the four core dimensions are always present and
 * always kind "core"; company-defined dimensions are always kind "custom" (spec 6a, 7.2).
 */
export function buildDimensionSet(custom: CustomDimension[]): DimensionSetResult {
  const seen = new Set<string>(CORE_DIMENSION_IDS);
  for (const c of custom) {
    if (typeof c.id !== "string" || !CUSTOM_ID.test(c.id)) return { ok: false, reason: `invalid_custom_id:${c.id}` };
    if (seen.has(c.id)) return { ok: false, reason: `duplicate_dimension:${c.id}` };
    seen.add(c.id);
  }
  return { ok: true, dims: [...CORE_DIMENSIONS, ...custom.map((c) => ({ id: c.id, kind: "custom" as const }))] };
}

const EPS = 1e-9;
const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Euclidean projection of p onto { lo <= w <= hi, sum(w) = total }.
 * Finds the shift lambda with sum(clamp(p - lambda, lo, hi)) = total by bisection.
 */
function projectBox(p: number[], lo: number[], hi: number[], total: number): number[] {
  if (p.length === 0) return [];
  let a = Math.min(...p.map((x, i) => x - hi[i]!));
  let b = Math.max(...p.map((x, i) => x - lo[i]!));
  const clampAt = (lambda: number) =>
    p.map((x, i) => Math.min(hi[i]!, Math.max(lo[i]!, x - lambda)));
  for (let iter = 0; iter < 200; iter++) {
    const mid = (a + b) / 2;
    if (sum(clampAt(mid)) > total) a = mid;
    else b = mid;
  }
  return clampAt((a + b) / 2);
}

/**
 * Normalize proposed weights onto the bounded set of spec 7.2 for the four core dimensions
 * plus any company-defined dimensions. Deterministic. An infeasible set is rejected,
 * never silently adjusted. `adjusted` is true if scaling or clamping changed anything.
 */
export function normalizeWeights(
  proposed: Record<string, number>,
  custom: CustomDimension[] = [],
): NormalizeResult {
  const set = buildDimensionSet(custom);
  if (!set.ok) return set;
  const dims = set.dims;
  const ids = dims.map((d) => d.id);
  const idSet = new Set(ids);
  for (const key of Object.keys(proposed)) {
    if (!idSet.has(key)) return { ok: false, reason: `unknown_dimension:${key}` };
  }
  const raw = ids.map((id) => (has(proposed, id) ? proposed[id] : 0));
  if (raw.some((x) => typeof x !== "number" || !Number.isFinite(x) || x < 0)) {
    return { ok: false, reason: "invalid_weight" };
  }
  const rawNums = raw as number[];
  const max = Math.max(...rawNums);
  if (max === 0) return { ok: false, reason: "no_weight" };

  // Overflow-safe rescale: divide by the max first, so no intermediate sum can overflow.
  const byMax = rawNums.map((x) => x / max);
  const total = sum(byMax);
  const scaled = byMax.map((x) => x / total);
  const rescaled = !(Math.abs(sum(rawNums) - 1) <= 1e-6);

  const lo = dims.map((d) => BOUNDS[d.kind].min);
  const hi = dims.map((d) => BOUNDS[d.kind].max);
  const coreIdx = dims.flatMap((d, i) => (d.kind === "core" ? [i] : []));
  const customIdx = dims.flatMap((d, i) => (d.kind === "custom" ? [i] : []));
  const pick = (arr: number[], idx: number[]) => idx.map((i) => arr[i]!);

  const coreLo = sum(pick(lo, coreIdx));
  const coreHi = sum(pick(hi, coreIdx));
  const customLo = sum(pick(lo, customIdx));
  const customHi = sum(pick(hi, customIdx));
  const cMin = Math.max(customLo, 1 - coreHi);
  const cMax = Math.min(customHi, BOUNDS.customTotalMax, 1 - coreLo);
  if (cMin > cMax + EPS) return { ok: false, reason: "infeasible_dimension_set" };

  let w = projectBox(scaled, lo, hi, 1);
  if (sum(pick(w, customIdx)) > cMax + EPS) {
    const cw = projectBox(pick(scaled, customIdx), pick(lo, customIdx), pick(hi, customIdx), cMax);
    const kw = projectBox(pick(scaled, coreIdx), pick(lo, coreIdx), pick(hi, coreIdx), 1 - cMax);
    w = new Array<number>(dims.length).fill(0);
    customIdx.forEach((i, k) => (w[i] = cw[k]!));
    coreIdx.forEach((i, k) => (w[i] = kw[k]!));
  }

  // Post-conditions: never return weights that break an invariant.
  const okBounds = w.every((x, i) => Number.isFinite(x) && x >= lo[i]! - EPS && x <= hi[i]! + EPS);
  const okSum = Math.abs(sum(w) - 1) <= 1e-9;
  const okCustom = sum(pick(w, customIdx)) <= BOUNDS.customTotalMax + EPS;
  if (!okBounds || !okSum || !okCustom) return { ok: false, reason: "normalization_failed" };

  const weights: Record<string, number> = Object.create(null);
  ids.forEach((id, i) => (weights[id] = w[i]!));
  const clamped = w.some((x, i) => Math.abs(x - scaled[i]!) > 1e-6);
  return { ok: true, weights, adjusted: rescaled || clamped };
}

export type DimensionScore = number | "no_evidence";

/** Throws unless the weights obey the spec 7.2 bounds (individual and custom-total). */
function assertWeightPolicy(weights: Record<string, number>): void {
  let customTotal = 0;
  for (const id of Object.keys(weights)) {
    const kind: DimensionKind = (CORE_DIMENSION_IDS as readonly string[]).includes(id) ? "core" : "custom";
    const w = weights[id]!;
    if (w < BOUNDS[kind].min - EPS || w > BOUNDS[kind].max + EPS) {
      throw new Error(`weight for ${id} is outside the policy bounds`);
    }
    if (kind === "custom") customTotal += w;
  }
  if (customTotal > BOUNDS.customTotalMax + EPS) throw new Error("custom weights exceed the total cap");
}

/**
 * Evidence score in [0, 1]: sum(weight_i * score_i) / 4 over ALL dimensions in the set.
 * It rates the strength of a candidate's approved evidence against a job's requirements. It is never
 * a rating of the person and must not be used to hide, reject or screen out anyone (spec 7.2).
 * Weights must include every core dimension, be finite, obey the policy bounds, and sum to 1.
 * `no_evidence` contributes 0 but is a gap, not a low score (spec 7.2).
 */
export function evidenceScore(
  weights: Record<string, number>,
  scores: Record<string, DimensionScore>,
): number {
  const ids = Object.keys(weights);
  for (const core of CORE_DIMENSION_IDS) {
    if (!ids.includes(core)) throw new Error(`missing core dimension ${core}`);
  }
  for (const id of ids) {
    if (!(CORE_DIMENSION_IDS as readonly string[]).includes(id) && !CUSTOM_ID.test(id)) {
      throw new Error(`unknown dimension ${id}`);
    }
    const w = weights[id]!;
    if (typeof w !== "number" || !Number.isFinite(w) || w < 0) throw new Error(`invalid weight for ${id}`);
  }
  assertWeightPolicy(weights);
  if (Math.abs(sum(ids.map((id) => weights[id]!)) - 1) > 1e-6) throw new Error("weights must sum to 1");
  let acc = 0;
  for (const id of ids) {
    if (!has(scores, id)) throw new Error(`missing score for ${id}`);
    const s = scores[id]!;
    if (s === "no_evidence") continue;
    if (!Number.isInteger(s) || s < 1 || s > 4) throw new Error(`invalid score for ${id}: ${s}`);
    acc += weights[id]! * s;
  }
  return acc / 4;
}

export interface SupportingReceipt {
  sourceId: string;
  /** Direct evidence (e.g. a shipped repo), as opposed to self-described. */
  direct: boolean;
}

export type Confidence = "low" | "medium" | "high";

/** Spec 7.2 confidence rule. */
export function confidence(receipts: SupportingReceipt[]): Confidence {
  const n = receipts.length;
  const sources = new Set(receipts.map((r) => r.sourceId)).size;
  const direct = receipts.filter((r) => r.direct).length;
  if (n >= 3 && sources >= 2 && direct >= 2) return "high";
  if (n >= 2 || direct >= 1) return "medium";
  return "low";
}
