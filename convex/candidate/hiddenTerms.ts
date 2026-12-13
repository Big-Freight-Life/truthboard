import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * Terms that must never reach a judgment provider for this candidate (their name, employers or clients they keep
 * private). Hook: none are stored yet, so this returns an empty list until the hidden-terms settings land. Every support
 * check already passes the list to the judgment state checker, which refuses any text containing one of them, and the
 * candidate then sees a masking_refused result instead of a silent "unsupported".
 */
export async function hiddenTermsFor(_ctx: QueryCtx, _candidateId: Id<"users">): Promise<string[]> {
  const terms: string[] = [];
  // The checker treats a blank term as an error, so blanks are dropped here rather than refusing every check.
  return terms.map((term) => term.trim()).filter((term) => term.length > 0);
}
