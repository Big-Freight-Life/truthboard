import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/**
 * Insert-only, hash-chained audit and access logs. This file is the only place that writes either table.
 * Every append runs inside the caller's mutation, so it commits or rolls back with the action it records.
 * Nothing here patches, replaces or deletes a log row (a test scans the codebase to keep it that way).
 */
export const GENESIS_HASH = "0".repeat(64);
/** The two hash-chained logs: written only by appendAudit and appendAccess here, never patched (SC1: a migration may not write them). */
export const LOG_TABLES = ["auditLog", "accessLog"] as const;

const MAX_FIELD = 128;
const CONTROL = /[\u0000-\u001f\u007f]/;

function checked(name: string, value: string): string {
  if (value.length === 0 || value.length > MAX_FIELD || CONTROL.test(value)) throw new Error(`invalid log field: ${name}`);
  return value;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

type AuditFields = { seq: number; at: number; actorId: string; action: string; targetKind: string; targetId: string; reason: string | null };
type AccessFields = { seq: number; at: number; candidateId: string; actorId: string; companyId: string | null; jobId: string | null; kind: string };

// Fixed field order inside a JSON array: no ambiguity about where one field ends and the next begins.
const auditHash = (f: AuditFields, prevHash: string) =>
  sha256Hex(JSON.stringify(["audit", f.seq, f.at, f.actorId, f.action, f.targetKind, f.targetId, f.reason, prevHash]));
const accessHash = (f: AccessFields, prevHash: string) =>
  sha256Hex(JSON.stringify(["access", f.seq, f.at, f.candidateId, f.actorId, f.companyId, f.jobId, f.kind, prevHash]));

export type AuditEntry = { actorId: Id<"users"> | "system"; action: string; targetKind: string; targetId: string; reason?: string };

export async function appendAudit(ctx: MutationCtx, entry: AuditEntry): Promise<void> {
  const last = await ctx.db.query("auditLog").withIndex("by_seq").order("desc").first();
  const fields: AuditFields = {
    seq: (last?.seq ?? 0) + 1,
    at: Date.now(),
    actorId: entry.actorId,
    action: checked("action", entry.action),
    targetKind: checked("targetKind", entry.targetKind),
    targetId: checked("targetId", entry.targetId),
    reason: entry.reason === undefined ? null : checked("reason", entry.reason),
  };
  const prevHash = last?.hash ?? GENESIS_HASH;
  await ctx.db.insert("auditLog", { seq: fields.seq, at: fields.at, actorId: entry.actorId, action: fields.action, targetKind: fields.targetKind, targetId: fields.targetId, ...(fields.reason === null ? {} : { reason: fields.reason }), prevHash, hash: await auditHash(fields, prevHash) });
}

export type AccessKind = "reveal" | "identity-read" | "document-access" | "evidence-read";
export type AccessEntry = {
  candidateId: Id<"users">;
  actorId: Id<"users">;
  kind: AccessKind;
  companyId?: Id<"companies">;
  jobId?: Id<"jobs">;
};

export async function appendAccess(ctx: MutationCtx, entry: AccessEntry): Promise<void> {
  const last = await ctx.db.query("accessLog").withIndex("by_seq").order("desc").first();
  const fields: AccessFields = {
    seq: (last?.seq ?? 0) + 1,
    at: Date.now(),
    candidateId: entry.candidateId,
    actorId: entry.actorId,
    companyId: entry.companyId ?? null,
    jobId: entry.jobId ?? null,
    kind: entry.kind,
  };
  const prevHash = last?.hash ?? GENESIS_HASH;
  await ctx.db.insert("accessLog", {
    seq: fields.seq,
    at: fields.at,
    candidateId: entry.candidateId,
    actorId: entry.actorId,
    ...(entry.companyId ? { companyId: entry.companyId } : {}),
    ...(entry.jobId ? { jobId: entry.jobId } : {}),
    kind: entry.kind,
    prevHash,
    hash: await accessHash(fields, prevHash),
  });
}

export type ChainResult = { ok: true; length: number } | { ok: false; brokenAtSeq: number };

/**
 * Recomputes every hash and link. Catches edits, deleted entries and reordering. It cannot catch removal
 * of the newest entries on its own; compare `length` with an externally stored checkpoint for that.
 */
export async function verifyChain(ctx: QueryCtx | MutationCtx, table: "auditLog" | "accessLog"): Promise<ChainResult> {
  let expectedPrev = GENESIS_HASH;
  let expectedSeq = 1;
  const rows = table === "auditLog"
    ? await ctx.db.query("auditLog").withIndex("by_seq").collect() // full-read: the chain check recomputes every entry's hash
    : await ctx.db.query("accessLog").withIndex("by_seq").collect(); // full-read: the chain check recomputes every entry's hash
  for (const row of rows) {
    if (row.seq !== expectedSeq || row.prevHash !== expectedPrev) return { ok: false, brokenAtSeq: row.seq };
    const recomputed = "action" in row
      ? await auditHash({ ...row, reason: row.reason ?? null }, row.prevHash)
      : await accessHash({ ...row, companyId: row.companyId ?? null, jobId: row.jobId ?? null }, row.prevHash);
    if (recomputed !== row.hash) return { ok: false, brokenAtSeq: row.seq };
    expectedPrev = row.hash;
    expectedSeq += 1;
  }
  return { ok: true, length: rows.length };
}

/**
 * (C4) One candidate's own access-log entries, newest first. Read-only; its only caller is the candidate's self-access
 * reader (`candidateAccount.ts`), which passes the id from its `candidate.self` capability and drops `actorId`.
 */
export async function accessEntriesFor(ctx: QueryCtx | MutationCtx, candidateId: Id<"users">) {
  return ctx.db.query("accessLog").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).order("desc").collect();
}
