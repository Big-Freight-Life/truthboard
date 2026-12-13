import { describe, expect, it } from "vitest";
import { inputsHashFor, viewHashFor } from "./hashes";

const e = (snapshotHash: string, text = "t", location = "p1") => ({ snapshotHash, text, location });
const x = (id: string, snapshotHash = "s", over: Partial<{ location: string; effectiveDate: number | null; dateCandidates: { kind: "source_work" | "publication" | "self_reported"; date: number }[] }> = {}) => ({
  _id: id, snapshotHash, location: "p1", effectiveDate: null as number | null, dateCandidates: [] as { kind: "source_work" | "publication" | "self_reported"; date: number }[], ...over,
});

describe("receipt hashes", () => {
  it("inputsHash identifies the set of excerpts, not the order they are listed in", async () => {
    expect(await inputsHashFor([x("e1", "a"), x("e2", "b")])).toBe(await inputsHashFor([x("e2", "b"), x("e1", "a")]));
  });

  it("inputsHash separates two different excerpts that share a snapshot hash", async () => {
    expect(await inputsHashFor([x("e1", "same")])).not.toBe(await inputsHashFor([x("e2", "same")]));
    expect(await inputsHashFor([x("e1", "same"), x("e2", "same")])).not.toBe(await inputsHashFor([x("e1", "same")]));
  });

  it("inputsHash changes with the snapshot, location, effective date and date candidates", async () => {
    const base = await inputsHashFor([x("e1")]);
    for (const changed of [
      inputsHashFor([x("e1", "other")]),
      inputsHashFor([x("e1", "s", { location: "p2" })]),
      inputsHashFor([x("e1", "s", { effectiveDate: 5 })]),
      inputsHashFor([x("e1", "s", { dateCandidates: [{ kind: "publication", date: 5 }] })]),
      inputsHashFor([x("e1", "s", { dateCandidates: [{ kind: "self_reported", date: 5 }] })]),
      inputsHashFor([x("e1", "s", { dateCandidates: [{ kind: "publication", date: 6 }] })]),
    ]) expect(await changed).not.toBe(base);
  });

  it("inputsHash tells apart date candidates that differ only in kind, or only in date", async () => {
    const withCandidate = (kind: "source_work" | "publication" | "self_reported", date: number) => inputsHashFor([x("e1", "s", { dateCandidates: [{ kind, date }] })]);
    expect(await withCandidate("publication", 5)).not.toBe(await withCandidate("self_reported", 5));
    expect(await withCandidate("publication", 5)).not.toBe(await withCandidate("publication", 6));
    expect(await withCandidate("publication", 5)).toBe(await withCandidate("publication", 5));
  });

  it("inputsHash cannot be made to match by shifting text between fields", async () => {
    expect(await inputsHashFor([x("ab", "c")])).not.toBe(await inputsHashFor([x("a", "bc")]));
  });

  it("viewHash changes with the claim, any excerpt text, location or snapshot, and the excerpt order shown", async () => {
    const base = await viewHashFor("claim", [e("a", "text", "p1"), e("b", "text2", "p2")]);
    expect(await viewHashFor("claim", [e("a", "text", "p1"), e("b", "text2", "p2")])).toBe(base);
    for (const changed of [
      viewHashFor("other claim", [e("a", "text", "p1"), e("b", "text2", "p2")]),
      viewHashFor("claim", [e("a", "TEXT", "p1"), e("b", "text2", "p2")]),
      viewHashFor("claim", [e("a", "text", "p9"), e("b", "text2", "p2")]),
      viewHashFor("claim", [e("z", "text", "p1"), e("b", "text2", "p2")]),
      viewHashFor("claim", [e("b", "text2", "p2"), e("a", "text", "p1")]),
    ]) expect(await changed).not.toBe(base);
  });

  it("the claim and the excerpts cannot be shifted across each other to give the same view hash", async () => {
    expect(await viewHashFor("ab", [e("c")])).not.toBe(await viewHashFor("a", [e("bc")]));
  });

  it("produces 64 lowercase hex characters", async () => {
    expect(await inputsHashFor([x("e1")])).toMatch(/^[0-9a-f]{64}$/);
    expect(await viewHashFor("c", [e("a")])).toMatch(/^[0-9a-f]{64}$/);
  });
});
