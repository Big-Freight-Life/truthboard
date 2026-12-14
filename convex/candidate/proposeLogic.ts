import { maskLinksAndEmails } from "./judgmentText";
import { MAX_CLAIM_LENGTH, MAX_EXCERPTS_PER_RECEIPT } from "./receiptLimits";

export const MAX_PROPOSALS = 20;
export const MAX_GENERATION_EXCERPT_CHARS = 4_000;
export const MAX_GENERATION_STATE_CHARS = 24_000;
export const MAX_GENERATION_OUTPUT_CHARS = 32_000;

type Excerpt = { id: string; text: string };
type Proposal = { claim: string; excerptIds: string[] };

/**
 * Only excerpts are projected; source titles, URLs, candidate ids and storage metadata cannot enter generation state.
 * Every cap counts code points (one unit throughout, so an emoji is one, never two), and the budget never goes negative.
 */
export function buildProposalState(excerpts: readonly Excerpt[]) {
  let remaining = MAX_GENERATION_STATE_CHARS;
  const projected = excerpts.map(({ id, text }) => {
    const bounded = Array.from(text).slice(0, Math.min(MAX_GENERATION_EXCERPT_CHARS, Math.max(0, remaining)));
    remaining -= bounded.length; // the pre-redaction length, so removing links never frees budget for later excerpts
    // Mask, then cut back to the bounded length: a placeholder longer than the link it replaced cannot break a cap.
    const safeText = Array.from(maskLinksAndEmails(bounded.join(""))).slice(0, bounded.length).join("");
    return { excerptId: id, text: safeText };
  }).filter((item) => item.text.length > 0);
  return JSON.stringify({ excerpts: projected });
}

/** Strict JSON parser: exact object keys, bounded arrays/strings, and citations constrained to this source's excerpt set. */
export function parseProposals(raw: string, allowedIds: ReadonlySet<string>): Proposal[] {
  if (raw.length > MAX_GENERATION_OUTPUT_CHARS) throw new Error("proposal_output_too_large");
  const parsed: unknown = JSON.parse(raw);
  if (!record(parsed) || !exactKeys(parsed, ["proposals"]) || !Array.isArray(parsed.proposals) || parsed.proposals.length > MAX_PROPOSALS) {
    throw new Error("invalid_proposal_schema");
  }
  return parsed.proposals.map((item) => {
    if (!record(item) || !exactKeys(item, ["claim", "excerptIds"]) || typeof item.claim !== "string" || !Array.isArray(item.excerptIds)) {
      throw new Error("invalid_proposal_schema");
    }
    if (Array.from(item.claim).length > MAX_CLAIM_LENGTH || item.excerptIds.length < 1 || item.excerptIds.length > MAX_EXCERPTS_PER_RECEIPT ||
        item.excerptIds.some((id) => typeof id !== "string" || !allowedIds.has(id)) || new Set(item.excerptIds).size !== item.excerptIds.length) {
      throw new Error("invalid_proposal_schema");
    }
    return { claim: item.claim, excerptIds: item.excerptIds as string[] };
  });
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function exactKeys(value: Record<string, unknown>, expected: string[]) {
  return Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key));
}
