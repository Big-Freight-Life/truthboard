import { sha256Hex } from "./sha256";
import { assertVersion, nextVersion } from "./versions";

export type ReceiptState = "suggested" | "approved" | "rejected" | "withdrawn" | "invalidated";

/** SHA-256 of the claim text, binding a validation to the exact claim it checked. */
export function claimHash(claim: string): string {
  if (typeof claim !== "string") throw new Error("claim must be a string");
  // JSON.stringify escapes unpaired surrogates, so claims that plain UTF-8 encoding would conflate stay distinct.
  return sha256Hex(JSON.stringify(claim));
}

/** Result of server-side citation validation, bound to one receipt, version, claim and input set. */
export interface ReceiptValidation {
  receiptId: string;
  receiptVersion: number;
  claimHash: string;
  inputsHash: string;
}

export interface ReceiptRecord {
  id: string;
  version: number;
  state: ReceiptState;
  claim: string;
  /** Hash of the exact redacted view the candidate previews and approves. */
  viewHash: string;
  /** Hash of the supporting inputs: excerpt ids, snapshot hashes, evidence dates, support mode. */
  inputsHash: string;
  validation: ReceiptValidation | null;
  /** How many excerpts the receipt cites. Approval requires at least one: a claim with no evidence is never shared. */
  excerptCount?: number;
}

export type ApprovalChannel = "ui" | "mcp" | "system";

export interface ApprovalConfirmation {
  /**
   * MUST be derived by the server from the authenticated session type, never read from a
   * request body, header or tool argument.
   */
  channel: ApprovalChannel;
  receiptId: string;
  receiptVersion: number;
  /** The server-computed hash of the redacted view the candidate actually confirmed. */
  viewHash: string;
}

function validationMatches(r: ReceiptRecord, v: ReceiptValidation): boolean {
  return (
    v.receiptId === r.id &&
    v.receiptVersion === r.version &&
    v.claimHash === claimHash(r.claim) &&
    v.inputsHash === r.inputsHash
  );
}

function hasExcerpts(count: number | undefined): boolean {
  return typeof count === "number" && Number.isSafeInteger(count) && count >= 1;
}

function requireState(r: ReceiptRecord, allowed: ReceiptState[], action: string): void {
  if (!allowed.includes(r.state)) {
    throw new Error(`cannot ${action} a receipt in state ${r.state}`);
  }
}

/** Server-side citation validation passed for this exact version and input set. */
export function recordValidation(r: ReceiptRecord, validation: ReceiptValidation): ReceiptRecord {
  assertVersion(r.version, "receipt version");
  requireState(r, ["suggested"], "validate");
  if (!validationMatches(r, validation)) {
    throw new Error("validation does not match this receipt, version, claim and inputs");
  }
  return { ...r, validation };
}

/**
 * Approval needs: first-party UI, a confirmation bound to this receipt id, version and redacted
 * view, AND a passed citation validation for this exact version and inputs (spec 4, 10).
 */
export function approve(r: ReceiptRecord, c: ApprovalConfirmation): ReceiptRecord {
  assertVersion(r.version, "receipt version");
  requireState(r, ["suggested"], "approve");
  if (c.channel !== "ui") throw new Error("approval requires first-party UI");
  if (c.receiptId !== r.id || c.receiptVersion !== r.version) {
    throw new Error("confirmation is bound to a different receipt version");
  }
  if (c.viewHash !== r.viewHash) throw new Error("confirmation does not match the current redacted view");
  if (!hasExcerpts(r.excerptCount)) throw new Error("receipt cites no excerpts");
  if (r.validation === null || !validationMatches(r, r.validation)) {
    throw new Error("receipt has not passed citation validation");
  }
  return { ...r, state: "approved" };
}

export function reject(r: ReceiptRecord): ReceiptRecord {
  requireState(r, ["suggested"], "reject");
  return { ...r, state: "rejected" };
}

export function withdraw(r: ReceiptRecord): ReceiptRecord {
  requireState(r, ["approved"], "withdraw");
  return { ...r, state: "withdrawn" };
}

export function invalidate(r: ReceiptRecord): ReceiptRecord {
  requireState(r, ["suggested", "approved"], "invalidate");
  return { ...r, state: "invalidated" };
}

export interface ReceiptChange {
  claim: string;
  viewHash: string;
  inputsHash: string;
  /** The new version's excerpt count; when given it must be at least one. */
  excerptCount?: number;
}

/**
 * Any change to the claim, the redacted view, or the supporting inputs (dates, support mode,
 * excerpts) creates a NEW version in `suggested` with validation cleared (spec 4).
 */
export function reviseReceipt(r: ReceiptRecord, change: ReceiptChange): ReceiptRecord {
  assertVersion(r.version, "receipt version");
  for (const field of [change.claim, change.viewHash, change.inputsHash]) {
    if (typeof field !== "string") throw new Error("a receipt change needs a claim, viewHash and inputsHash string");
  }
  if (change.excerptCount !== undefined && !hasExcerpts(change.excerptCount)) throw new Error("a receipt must cite at least one excerpt");
  if (change.claim === r.claim && change.viewHash === r.viewHash && change.inputsHash === r.inputsHash) {
    throw new Error("no change");
  }
  // Assign the changeable fields explicitly: extra properties on `change` (an id, a state, a validation)
  // must never overwrite the receipt's identity or skip the reset to an unvalidated, suggested new version.
  return {
    ...r,
    claim: change.claim,
    viewHash: change.viewHash,
    inputsHash: change.inputsHash,
    ...(change.excerptCount !== undefined ? { excerptCount: change.excerptCount } : {}),
    version: nextVersion(r.version, "receipt version"),
    state: "suggested",
    validation: null,
  };
}

/** Only approved receipts are ever scored or shown to recruiters. */
export function isScorable(r: ReceiptRecord): boolean {
  return r.state === "approved";
}
