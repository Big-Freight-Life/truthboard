import { ConvexError } from "convex/values";

/** Limits for a receipt's content, shared by proposals (validation.ts, proposeLogic.ts) and candidate edits (receipts.ts). */
export const MAX_CLAIM_LENGTH = 500;
export const MAX_EXCERPTS_PER_RECEIPT = 5;

/** Claim length in code points, so an emoji counts once, the same unit parseProposals uses. */
export function claimLength(claim: string): number {
  return Array.from(claim).length;
}

/**
 * A candidate's edit must keep a real receipt: a trimmed claim of 1..MAX_CLAIM_LENGTH code points and
 * 1..MAX_EXCERPTS_PER_RECEIPT distinct excerpt ids. A claim with no excerpts could never be checked, so it is refused here.
 * Returns the trimmed claim.
 */
export function checkReceiptEdit(claim: string, excerptIds: readonly string[]): string {
  const trimmed = claim.trim();
  if (trimmed.length === 0 || claimLength(trimmed) > MAX_CLAIM_LENGTH) throw new ConvexError("invalid_claim");
  if (excerptIds.length < 1 || excerptIds.length > MAX_EXCERPTS_PER_RECEIPT || new Set(excerptIds).size !== excerptIds.length) {
    throw new ConvexError("invalid_excerpts");
  }
  return trimmed;
}
