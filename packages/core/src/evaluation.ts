import { sha256Hex } from "./sha256";
import { assertVersion, isGeneration, isVersion } from "./versions";

export interface ReceiptVersionRef {
  id: string;
  version: number;
}

/** Hash of the FULL approved Receipt set (not only cited ones). Order-independent. */
export function approvedInputSetHash(refs: ReceiptVersionRef[]): string {
  const seen = new Set<string>();
  const lines = refs.map((r) => {
    if (!/^[A-Za-z0-9_-]+$/.test(r.id)) throw new Error(`invalid receipt id: ${r.id}`);
    if (!isVersion(r.version)) {
      throw new Error(`invalid receipt version for ${r.id}`);
    }
    if (seen.has(r.id)) throw new Error(`duplicate receipt id: ${r.id}`);
    seen.add(r.id);
    return `${r.id}@${r.version}`;
  });
  lines.sort();
  return sha256Hex(lines.join("\n"));
}

export type EvaluationStatus = "pending" | "complete" | "error" | "stale" | "superseded";

/** Everything that defines which Evaluation is "the current one" for a candidate and job. */
export interface EvaluationContext {
  candidateId: string;
  jobId: string;
  jobVersion: number;
  rubricVersion: string;
  promptVersion: string;
  modelConfig: string;
  inputSetHash: string;
}

export interface EvaluationRecord extends EvaluationContext {
  id: string;
  status: EvaluationStatus;
  requestGeneration: number;
  validUntil: Date | null;
}

export type EffectiveContext = EvaluationContext;

function assertValidNow(now: Date): void {
  if (!(now instanceof Date) || Number.isNaN(now.getTime())) throw new Error("invalid now");
}

/** Shared by reads and publication so the two can never disagree (spec 4, single predicate). */
function sameContext(a: EvaluationContext, b: EvaluationContext): boolean {
  return (
    a.candidateId === b.candidateId &&
    a.jobId === b.jobId &&
    a.jobVersion === b.jobVersion &&
    a.rubricVersion === b.rubricVersion &&
    a.promptVersion === b.promptVersion &&
    a.modelConfig === b.modelConfig &&
    a.inputSetHash === b.inputSetHash
  );
}

function expiryState(validUntil: Date | null, now: Date): "valid" | "expired" | "invalid" {
  if (validUntil === null) return "valid";
  if (!(validUntil instanceof Date) || Number.isNaN(validUntil.getTime())) return "invalid";
  return now < validUntil ? "valid" : "expired";
}

/**
 * The single validity predicate (spec 4), shared by publication and reads of scores. It never affects list order.
 * Scoped to one candidate, job and job version. Takes the highest-generation `complete`
 * result and returns it only if it is still valid. It never falls back to an older generation,
 * and an ambiguous top generation (two complete results) or a malformed expiry fails closed.
 */
export function selectValid(
  evaluations: EvaluationRecord[],
  effective: EffectiveContext,
  now: Date,
): EvaluationRecord | null {
  assertValidNow(now);
  assertVersion(effective.jobVersion, "job version");
  const complete = evaluations.filter(
    (e) =>
      e.status === "complete" &&
      e.candidateId === effective.candidateId &&
      e.jobId === effective.jobId &&
      e.jobVersion === effective.jobVersion,
  );
  if (complete.length === 0) return null;
  if (complete.some((e) => !isGeneration(e.requestGeneration) || !isVersion(e.jobVersion))) return null;
  const topGeneration = Math.max(...complete.map((e) => e.requestGeneration));
  const tops = complete.filter((e) => e.requestGeneration === topGeneration);
  if (tops.length !== 1) return null;
  const top = tops[0]!;
  if (!sameContext(top, effective)) return null;
  return expiryState(top.validUntil, now) === "valid" ? top : null;
}

export interface WorkerContext extends EvaluationContext {
  requestGeneration: number;
  deletionGeneration: number;
  /** Version fingerprint of the compliance eligibility decision the worker started under. */
  eligibilityRulesVersion: string | null;
}

export interface CurrentState extends WorkerContext {
  tombstoned: boolean;
  /** Eligibility re-evaluated NOW, inside the commit transaction. */
  eligibilityAllowed: boolean;
  /**
   * Request generations that already have a `complete` Evaluation for this candidate, job and job version,
   * read inside the commit transaction. A retry for one of them must not create a second result, because two
   * complete results at the top generation make reads fail closed (selectValid returns null).
   */
  completeGenerations: readonly number[];
}

export type PublishDecision =
  | "publish"
  | "discard_deleted"
  | "ineligible"
  | "superseded"
  | "already_published"
  | "expired";

/**
 * Compare-and-set decision at worker commit (spec 4, 8.3). Applies the same conditions as
 * `selectValid` plus deletion and eligibility, so a stale result is never published.
 * Precedence: deletion (discard ALL content) > ineligible > superseded (including a higher complete generation that
 * reads would select instead) > already published > expired > publish.
 * A worker retry whose generation already has a complete result gets `already_published` and must not write.
 * Eligibility counts as allowed only with a non-empty compliance rules fingerprint that did not change.
 */
export function publishDecision(
  started: WorkerContext,
  current: CurrentState,
  resultValidUntil: Date | null,
  now: Date,
): PublishDecision {
  if (started.candidateId !== current.candidateId || started.jobId !== current.jobId) {
    throw new Error("worker context belongs to a different candidate or job");
  }
  // Deletion wins over everything, including malformed result metadata and an invalid clock: the content must be
  // discarded even if the rest of the worker's output is broken.
  if (current.tombstoned || started.deletionGeneration !== current.deletionGeneration) {
    return "discard_deleted";
  }
  assertValidNow(now);
  for (const g of [started.requestGeneration, started.deletionGeneration, current.requestGeneration, current.deletionGeneration]) {
    if (!isGeneration(g)) throw new Error("invalid generation");
  }
  assertVersion(started.jobVersion, "job version");
  assertVersion(current.jobVersion, "job version");
  const expiry = expiryState(resultValidUntil, now);
  if (expiry === "invalid") throw new Error("invalid validUntil");
  if (!Array.isArray(current.completeGenerations)) throw new Error("completeGenerations must be an array");
  for (const g of current.completeGenerations) if (!isGeneration(g)) throw new Error("invalid generation");
  const rules = started.eligibilityRulesVersion;
  if (
    !current.eligibilityAllowed ||
    typeof rules !== "string" ||
    rules === "" ||
    rules !== current.eligibilityRulesVersion
  ) {
    return "ineligible";
  }
  if (started.requestGeneration !== current.requestGeneration || !sameContext(started, current)) {
    return "superseded";
  }
  // Reads take the highest complete generation and never fall back, so a result below an existing complete one could
  // never be selected: refuse it here with the same rule.
  if (current.completeGenerations.some((g) => g > started.requestGeneration)) return "superseded";
  if (current.completeGenerations.includes(started.requestGeneration)) return "already_published";
  return expiry === "expired" ? "expired" : "publish";
}
