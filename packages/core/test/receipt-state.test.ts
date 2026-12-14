import { describe, expect, it } from "vitest";
import {
  approve,
  claimHash,
  invalidate,
  isScorable,
  recordValidation,
  reject,
  reviseReceipt,
  withdraw,
  type ApprovalConfirmation,
  type ReceiptRecord,
} from "../src/receipt-state";

const base: ReceiptRecord = {
  id: "r1",
  version: 1,
  state: "suggested",
  claim: "Built X",
  viewHash: "v1",
  inputsHash: "i1",
  validation: null,
  excerptCount: 1,
};
const validationFor = (r: ReceiptRecord) => ({
  receiptId: r.id,
  receiptVersion: r.version,
  claimHash: claimHash(r.claim),
  inputsHash: r.inputsHash,
});
const validated = (r: ReceiptRecord) => recordValidation(r, validationFor(r));
const confirm = (r: ReceiptRecord, over: Partial<ApprovalConfirmation> = {}): ApprovalConfirmation => ({
  channel: "ui",
  receiptId: r.id,
  receiptVersion: r.version,
  viewHash: r.viewHash,
  ...over,
});

describe("approve", () => {
  it("approves a validated receipt from the first-party UI with a matching confirmation", () => {
    const r = validated(base);
    expect(approve(r, confirm(r)).state).toBe("approved");
  });
  it("refuses a receipt that has not passed citation validation", () => {
    expect(() => approve(base, confirm(base))).toThrow(/citation validation/);
  });
  it("refuses a validation recorded for different inputs, an older version, another claim or another receipt", () => {
    const v = validationFor(base);
    for (const bad of [{ inputsHash: "other" }, { receiptVersion: 0 }, { claimHash: claimHash("Built Y") }, { receiptId: "r2" }]) {
      const tampered = { ...base, validation: { ...v, ...bad } };
      expect(() => approve(tampered, confirm(tampered)), JSON.stringify(bad)).toThrow(/citation validation/);
    }
  });
  it("a validation for receipt A cannot approve receipt B, even with identical inputs and version", () => {
    const a = validated(base);
    const b: ReceiptRecord = { ...base, id: "r2", claim: "Built Y", validation: a.validation };
    expect(() => approve(b, confirm(b))).toThrow(/citation validation/);
    expect(() => recordValidation(b, validationFor(a))).toThrow(/does not match/);
  });
  it("a validation for one claim cannot approve a different claim on the same receipt id and inputs", () => {
    const a = validated(base);
    const changed: ReceiptRecord = { ...a, claim: "Built Y" };
    expect(() => approve(changed, confirm(changed))).toThrow(/citation validation/);
  });
  it("refuses an unsafe, zero, negative or fractional version, even with a hand-built matching validation", () => {
    for (const version of [2 ** 53, 0, -1, 1.5, NaN]) {
      const r = { ...base, version };
      expect(() => recordValidation(r, validationFor(r)), String(version)).toThrow(/invalid receipt version/);
      const forged = { ...r, validation: validationFor(r) };
      expect(() => approve(forged, confirm(forged)), String(version)).toThrow(/invalid receipt version/);
    }
  });
  it("refuses a validated receipt that cites no excerpts, or whose excerpt count is missing or not a positive integer", () => {
    for (const excerptCount of [0, -1, 1.5, NaN, 2 ** 53, undefined]) {
      const r = validated({ ...base, excerptCount });
      expect(() => approve(r, confirm(r)), String(excerptCount)).toThrow(/cites no excerpts/);
    }
    const one = validated({ ...base, excerptCount: 1 });
    expect(approve(one, confirm(one)).state).toBe("approved");
  });
  it("refuses MCP and system channels", () => {
    const r = validated(base);
    expect(() => approve(r, confirm(r, { channel: "mcp" }))).toThrow(/first-party UI/);
    expect(() => approve(r, confirm(r, { channel: "system" }))).toThrow(/first-party UI/);
  });
  it("refuses a confirmation bound to a different receipt id or version", () => {
    const r = validated(base);
    expect(() => approve(r, confirm(r, { receiptId: "r2" }))).toThrow(/different receipt version/);
    expect(() => approve(r, confirm(r, { receiptVersion: 0 }))).toThrow(/different receipt version/);
  });
  it("refuses a confirmation bound to a different redacted view", () => {
    const r = validated(base);
    expect(() => approve(r, confirm(r, { viewHash: "stale" }))).toThrow(/does not match/);
  });
  it("only approves suggested receipts", () => {
    const r = validated(base);
    const approved = approve(r, confirm(r));
    expect(() => approve(approved, confirm(approved))).toThrow(/cannot approve/);
  });
});

describe("recordValidation", () => {
  it("must match the receipt's exact id, version, claim and inputs, and only applies to suggested receipts", () => {
    const v = validationFor(base);
    for (const bad of [{ receiptVersion: 2 }, { inputsHash: "zzz" }, { claimHash: "zzz" }, { receiptId: "r9" }]) {
      expect(() => recordValidation(base, { ...v, ...bad }), JSON.stringify(bad)).toThrow(/does not match/);
    }
    const r = validated(base);
    expect(() => recordValidation(approve(r, confirm(r)), v)).toThrow(/cannot validate/);
  });
});

describe("transitions", () => {
  const r = validated(base);
  const approved = approve(r, confirm(r));
  it("rejects only suggested, withdraws only approved", () => {
    expect(reject(base).state).toBe("rejected");
    expect(() => reject(approved)).toThrow();
    expect(withdraw(approved).state).toBe("withdrawn");
    expect(() => withdraw(base)).toThrow();
  });
  it("invalidates suggested or approved, never a terminal state", () => {
    expect(invalidate(approved).state).toBe("invalidated");
    expect(invalidate(base).state).toBe("invalidated");
    expect(() => invalidate(reject(base))).toThrow();
  });
});

describe("reviseReceipt", () => {
  const r = validated(base);
  const approved = approve(r, confirm(r));
  it("a claim change creates a new suggested version with validation cleared and the edit stored", () => {
    const edited = reviseReceipt(approved, { claim: "Built Y", viewHash: "v2", inputsHash: "i3" });
    expect(edited).toMatchObject({ version: 2, state: "suggested", validation: null, claim: "Built Y", viewHash: "v2", inputsHash: "i3" });
    expect(isScorable(edited)).toBe(false);
  });
  it("carries a new excerpt count into the new version and refuses a change that cites no excerpts", () => {
    expect(reviseReceipt(approved, { claim: "Built Y", viewHash: "v2", inputsHash: "i3", excerptCount: 3 }).excerptCount).toBe(3);
    expect(reviseReceipt(approved, { claim: "Built Y", viewHash: "v2", inputsHash: "i3" }).excerptCount).toBe(1);
    for (const excerptCount of [0, -2, 0.5]) {
      expect(() => reviseReceipt(approved, { claim: "Built Y", viewHash: "v2", inputsHash: "i3", excerptCount }), String(excerptCount)).toThrow(/at least one excerpt/);
    }
  });
  it("refuses to revise past the safe-integer version limit instead of reusing a version", () => {
    const top = { ...base, version: Number.MAX_SAFE_INTEGER };
    expect(() => reviseReceipt(top, { claim: "Built Y", viewHash: "v2", inputsHash: "i1" })).toThrow(/version exhausted/);
  });
  it("an inputs-only change (dates or support mode) also creates a new version needing re-validation", () => {
    const edited = reviseReceipt(approved, { claim: "Built X", viewHash: "v1", inputsHash: "i2" });
    expect(edited).toMatchObject({ version: 2, state: "suggested", validation: null });
    expect(() => approve(edited, confirm(edited))).toThrow(/citation validation/);
  });
  it("a view-only change also creates a new version", () => {
    const edited = reviseReceipt(approved, { claim: "Built X", viewHash: "v2", inputsHash: "i1" });
    expect(edited.version).toBe(2);
  });
  it("the old confirmation cannot approve the revised version", () => {
    const old = confirm(r);
    const edited = validated(reviseReceipt(approved, { claim: "Built Y", viewHash: "v1", inputsHash: "i1" }));
    expect(() => approve(edited, old)).toThrow(/different receipt version/);
  });
  it("rejects a no-op edit", () => {
    expect(() => reviseReceipt(base, { claim: "Built X", viewHash: "v1", inputsHash: "i1" })).toThrow(/no change/);
  });
});

describe("isScorable", () => {
  it("is true only for approved", () => {
    const r = validated(base);
    const approved = approve(r, confirm(r));
    expect(isScorable(approved)).toBe(true);
    for (const x of [base, r, reject(base), withdraw(approved), invalidate(approved)]) {
      expect(isScorable(x)).toBe(false);
    }
  });
});

describe("transition matrix: every guard against every state", () => {
  const sug = validated(base);
  const apr = approve(sug, confirm(sug));
  const states = {
    suggested: sug,
    approved: apr,
    rejected: reject(base),
    withdrawn: withdraw(apr),
    invalidated: invalidate(apr),
  } as const;
  const allowed: Record<string, string[]> = {
    approve: ["suggested"],
    reject: ["suggested"],
    withdraw: ["approved"],
    invalidate: ["suggested", "approved"],
    validate: ["suggested"],
  };
  const ops: Record<string, (r: ReceiptRecord) => unknown> = {
    // validation and confirmation are otherwise valid, so only the STATE can cause a refusal
    approve: (r) => approve({ ...r, validation: validationFor(r) }, confirm(r)),
    reject: (r) => reject(r),
    withdraw: (r) => withdraw(r),
    invalidate: (r) => invalidate(r),
    validate: (r) => recordValidation(r, validationFor(r)),
  };
  for (const [op, run] of Object.entries(ops)) {
    for (const [state, receipt] of Object.entries(states)) {
      const ok = allowed[op]!.includes(state);
      it(`${op} from ${state}: ${ok ? "allowed" : "refused"}`, () => {
        if (ok) expect(() => run(receipt)).not.toThrow();
        else expect(() => run(receipt)).toThrow(new RegExp(`cannot ${op}`));
      });
    }
  }
  it("a withdrawn or invalidated receipt cannot be resurrected with its old confirmation", () => {
    for (const r of [states.withdrawn, states.invalidated, states.rejected]) {
      expect(() => approve(r, confirm(sug))).toThrow(/cannot approve/);
    }
  });
});

describe("claim hashing is exact", () => {
  const lone = (code: number) => String.fromCharCode(code); // an unpaired UTF-16 surrogate
  it("distinguishes claims that differ only in an unpaired surrogate, and from the replacement character", () => {
    const hashes = [`Built X${lone(0xd800)}`, `Built X${lone(0xd801)}`, `Built X${lone(0xdc00)}`, "Built X\ufffd", "Built X"].map(claimHash);
    expect(new Set(hashes).size).toBe(5);
  });
  it("one claim's validation cannot approve a claim that differs only in a surrogate", () => {
    const first = validated({ ...base, claim: `Built X${lone(0xd800)}` });
    const swapped: ReceiptRecord = { ...first, claim: `Built X${lone(0xd801)}` };
    expect(() => approve(swapped, confirm(swapped))).toThrow();
    expect(approve(first, confirm(first)).state).toBe("approved");
  });
  it("is stable and rejects a non-string claim", () => {
    expect(claimHash("Built X")).toBe(claimHash("Built X"));
    for (const bad of [undefined, null, 5, {}, ["Built X"]]) expect(() => claimHash(bad as never)).toThrow(/claim must be a string/);
  });
});

describe("reviseReceipt cannot be used to rewrite identity or state", () => {
  it("ignores extra properties on the change object", () => {
    const approvedReceipt = approve(validated(base), confirm(base));
    const hostile = { claim: "Built Y", viewHash: "v2", inputsHash: "i2", id: "r2", state: "approved", version: 99, validation: approvedReceipt.validation };
    const edited = reviseReceipt(approvedReceipt, hostile as never);
    expect(edited.id).toBe(approvedReceipt.id);
    expect(edited.state).toBe("suggested");
    expect(edited.version).toBe(approvedReceipt.version + 1);
    expect(edited.validation).toBeNull();
    expect(edited.claim).toBe("Built Y");
  });
  it("rejects a change whose fields are not strings", () => {
    const r = approve(validated(base), confirm(base));
    for (const bad of [{ claim: 5 }, { viewHash: undefined }, { inputsHash: null }]) {
      expect(() => reviseReceipt(r, { claim: "Built Y", viewHash: "v2", inputsHash: "i2", ...bad } as never)).toThrow(/needs a claim/);
    }
  });
});
