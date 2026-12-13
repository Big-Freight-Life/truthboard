/**
 * Receipt hashes are computed on the server from the stored content, never accepted from the browser.
 * `inputsHash` identifies the exact set of excerpts a receipt rests on; `viewHash` identifies the exact view a
 * candidate confirms (claim plus the excerpts shown). Editing either changes the hash, so an old confirmation
 * can never approve a changed receipt.
 */
type ExcerptView = { text: string; location: string; snapshotHash: string };
type DateCandidate = { kind: "source_work" | "publication" | "self_reported"; date: number };
/** Everything an evidence-date or support check depends on for one excerpt. */
type ExcerptInput = { _id: string; snapshotHash: string; location: string; effectiveDate: number | null; dateCandidates: DateCandidate[] };

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Binds the exact inputs a receipt rests on: each excerpt's identity, snapshot, location and date inputs, in a
 * canonical order. Two different excerpts with the same snapshot hash, or a changed location or date, give a
 * different hash.
 */
export function inputsHashFor(excerpts: ExcerptInput[]): Promise<string> {
  const canonical = excerpts
    .map((e) => [e._id, e.snapshotHash, e.location, e.effectiveDate, e.dateCandidates.map((c) => [c.kind, c.date])])
    .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : 0));
  return sha256Hex(JSON.stringify(["inputs", canonical]));
}

export function viewHashFor(claim: string, excerpts: ExcerptView[]): Promise<string> {
  return sha256Hex(JSON.stringify(["view", claim, excerpts.map((e) => [e.location, e.text, e.snapshotHash])]));
}
