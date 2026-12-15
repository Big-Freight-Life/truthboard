import { ConvexError, v } from "convex/values";
import { internalAction, internalMutation, internalQuery, mutation } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireCandidate } from "../authz/candidate";
import { MAX_NEW_SOURCES_PER_DAY, MAX_SOURCES_PER_CANDIDATE } from "./sourceLimits";
import { DOCUMENT_FAILURE_MESSAGES, MAX_OPEN_UPLOAD_TICKETS, ORIGINAL_MISSING_MESSAGE, SCREENING_WAITING_MESSAGE, UPLOAD_TICKET_TTL_MS } from "./documentLimits";
import { NO_SCANNER, configuredScanner, maxUploadBytes, screenUpload } from "./fileSafety";
import { consumeOpenTicket, parseDocument, isCurrentDocumentSource, sanitizeOriginalName, extensionHint, withinUploadSize } from "./documentLogic";

export const requestUpload = mutation({
  args: {},
  handler: async (ctx) => {
    const { candidateId } = await requireCandidate(ctx);
    const now = Date.now();
    const tickets = await ctx.db.query("uploadTickets").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
    const open = tickets.filter((ticket) => ticket.consumedAt === undefined && ticket.expiresAt > now);
    if (open.length >= MAX_OPEN_UPLOAD_TICKETS) throw new ConvexError("upload_ticket_limit");
    const sources = await ctx.db.query("sources").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
    if (sources.filter((source) => source.status !== "removed").length >= MAX_SOURCES_PER_CANDIDATE) throw new ConvexError("source_limit_reached");
    if (sources.filter((source) => source.createdAt > now - 86_400_000).length >= MAX_NEW_SOURCES_PER_DAY) throw new ConvexError("source_rate_limited");
    await ctx.db.insert("uploadTickets", { candidateId, createdAt: now, expiresAt: now + UPLOAD_TICKET_TTL_MS });
    return await ctx.storage.generateUploadUrl();
  },
});

export const registerUpload = mutation({
  args: { storageId: v.id("_storage"), fileName: v.string() },
  handler: async (ctx, { storageId, fileName }) => {
    const { candidateId } = await requireCandidate(ctx);
    const now = Date.now();
    const tickets = await ctx.db.query("uploadTickets").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();
    const ticket = await consumeOpenTicket(tickets, now, async (row) => { await ctx.db.patch(row._id, { consumedAt: now }); });
    if (!ticket) throw new ConvexError("upload_ticket_missing");
    const metadata = await ctx.db.system.get("_storage", storageId);
    if (!metadata) throw new ConvexError("file_unavailable");
    // Return, never throw, after deleting: a thrown error rolls the deletion back and the oversized file would stay.
    if (!await withinUploadSize(metadata.size, maxUploadBytes(), async () => { await ctx.storage.delete(storageId); })) return { status: "rejected" as const, reason: "file_too_large" as const };
    const duplicate = await ctx.db.query("sources").withIndex("by_storage", (q) => q.eq("storageId", storageId)).first();
    // A file already behind a source is never deleted here, whoever asks: it may be someone's evidence.
    if (duplicate) throw new ConvexError("storage_id_already_registered");
    const name = sanitizeOriginalName(fileName);
    const sourceId = await ctx.db.insert("sources", { candidateId, kind: "document", status: "pending", fetchGeneration: 1, fetchRequestedAt: now, storageId, contentHash: metadata.sha256, byteSize: metadata.size, originalName: name, documentType: extensionHint(name) ?? "text", screening: "quarantined", createdAt: now });
    // (FS1) Quarantined until screened: the type from its bytes, then the scanner. Only a clean original is parsed.
    await ctx.scheduler.runAfter(0, internal.candidate.documents.screenSource, { candidateId, sourceId, generation: 1 });
    return { status: "pending" as const, sourceId };
  },
});

const screeningValidator = v.union(
  v.object({ outcome: v.literal("refused"), code: v.union(v.literal("too_large"), v.literal("unsupported_type"), v.literal("type_mismatch")) }),
  v.object({ outcome: v.literal("clean"), type: v.union(v.literal("text"), v.literal("markdown"), v.literal("pdf")), scanner: v.string() }),
  v.object({ outcome: v.literal("infected"), scanner: v.string(), signature: v.string() }),
  v.object({ outcome: v.literal("waiting"), scanner: v.string(), result: v.union(v.literal("unavailable"), v.literal("error")) }),
  // The stored original was gone before it could be read: nothing to screen, nothing left to delete.
  v.object({ outcome: v.literal("missing") }),
);

/**
 * (FS1) Screens a quarantined upload: reads its bytes once, privately, for the type check and the scanner only.
 * Convex does not retry a scheduled action, so a failure after the source is known (reading the file, screening,
 * recording the verdict) is recorded as a scanner error instead: the file stays quarantined, never clean, and the
 * candidate sees the waiting message. A missing original can never be screened, so that source fails with its reason.
 */
export const screenSource = internalAction({
  args: { candidateId: v.id("users"), sourceId: v.id("sources"), generation: v.number() },
  handler: async (ctx, args): Promise<string> => {
    const source = await ctx.runQuery(internal.candidate.documents.getQuarantined, args);
    if (!source || !source.storageId) return "discarded";
    const storageId = source.storageId;
    let scannerName = NO_SCANNER;
    try {
      const scanner = configuredScanner(process.env);
      scannerName = scanner?.name ?? NO_SCANNER;
      const file = await ctx.storage.get(storageId);
      if (!file) return await ctx.runMutation(internal.candidate.documents.recordScreening, { ...args, storageId, screening: { outcome: "missing" } });
      const screening = await screenUpload(new Uint8Array(await file.arrayBuffer()), source.originalName ?? "", scanner);
      return await ctx.runMutation(internal.candidate.documents.recordScreening, { ...args, storageId, screening });
    } catch {
      const failed = { outcome: "waiting", scanner: scannerName, result: "error" } as const;
      return await ctx.runMutation(internal.candidate.documents.recordScreening, { ...args, storageId, screening: failed });
    }
  },
});

export const getQuarantined = internalQuery({
  args: { candidateId: v.id("users"), sourceId: v.id("sources"), generation: v.number() },
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.sourceId);
    if (!isCurrentDocumentSource(source, args.candidateId, args.generation) || source?.screening !== "quarantined") return null;
    return source;
  },
});

/**
 * (FS1) Records a screening for the current quarantined upload, or discards it (the source was removed or refreshed).
 * Refused and infected originals are deleted here; a clean one is released to the parser; otherwise it stays
 * quarantined. Every scanner verdict, or the lack of one, is a `fileScans` row.
 */
export const recordScreening = internalMutation({
  args: { candidateId: v.id("users"), sourceId: v.id("sources"), generation: v.number(), storageId: v.id("_storage"), screening: screeningValidator },
  handler: async (ctx, { candidateId, sourceId, generation, storageId, screening }): Promise<string> => {
    const source = await ctx.db.get(sourceId);
    if (!isCurrentDocumentSource(source, candidateId, generation) || source?.screening !== "quarantined" || source.storageId !== storageId) return "discarded";
    const now = Date.now();
    if (screening.outcome === "missing") {
      await ctx.db.patch(sourceId, { status: "failed", failureMessage: ORIGINAL_MISSING_MESSAGE, storageId: undefined, screening: undefined });
      return "missing";
    }
    if (screening.outcome === "refused") {
      await ctx.storage.delete(storageId);
      await ctx.db.patch(sourceId, { status: screening.code === "too_large" ? "failed" : "unreadable", failureMessage: DOCUMENT_FAILURE_MESSAGES[screening.code], storageId: undefined, screening: undefined });
      return "refused";
    }
    const scan = { candidateId, sourceId, storageId, scanner: screening.scanner, at: now };
    if (screening.outcome === "infected") {
      await ctx.db.insert("fileScans", { ...scan, result: "infected", signature: screening.signature });
      await ctx.storage.delete(storageId);
      await ctx.db.patch(sourceId, { status: "failed", failureMessage: DOCUMENT_FAILURE_MESSAGES.infected, storageId: undefined, screening: undefined });
      return "infected";
    }
    if (screening.outcome === "waiting") {
      await ctx.db.insert("fileScans", { ...scan, result: screening.result });
      await ctx.db.patch(sourceId, { failureMessage: SCREENING_WAITING_MESSAGE });
      return "waiting";
    }
    await ctx.db.insert("fileScans", { ...scan, result: "clean" });
    await ctx.db.patch(sourceId, { screening: "clean", documentType: screening.type, failureMessage: undefined });
    await ctx.scheduler.runAfter(0, internal.candidate.documents.parseSource, { candidateId, sourceId, generation });
    return "clean";
  },
});

export const parseSource = internalAction({
  args: { candidateId: v.id("users"), sourceId: v.id("sources"), generation: v.number() },
  handler: async (ctx, args): Promise<string> => {
    const source = await ctx.runQuery(internal.candidate.documents.getSource, { candidateId: args.candidateId, sourceId: args.sourceId, generation: args.generation });
    if (!source || source.candidateId !== args.candidateId || source.kind !== "document" || source.status !== "pending" || source.fetchGeneration !== args.generation || !source.storageId) return "discarded";
    const file = await ctx.storage.get(source.storageId);
    if (!file) return await ctx.runMutation(internal.candidate.sources.applyIngestion, { ...args, status: "failed", message: "The original file could not be read." });
    const result = await parseDocument(new Uint8Array(await file.arrayBuffer()));
    return await ctx.runMutation(internal.candidate.sources.applyIngestion, {
      ...args,
      status: result.status,
      message: result.status === "ingested" ? undefined : DOCUMENT_FAILURE_MESSAGES[result.code],
      text: result.status === "ingested" ? result.text : undefined,
      snapshotHash: result.status === "ingested" ? result.snapshotHash : undefined,
    });
  },
});

export const getSource = internalQuery({
  args: { candidateId: v.id("users"), sourceId: v.id("sources"), generation: v.number() },
  handler: async (ctx, args) => {
    const source = await ctx.db.get(args.sourceId);
    if (!isCurrentDocumentSource(source, args.candidateId, args.generation)) return null;
    // (FS1) Only a released original, with a clean scan of that same stored file, is ever read for parsing.
    if (source?.screening !== "clean" || !source.storageId) return null;
    const scans = await ctx.db.query("fileScans").withIndex("by_storage", (q) => q.eq("storageId", source.storageId!)).take(50);
    if (!scans.some((scan) => scan.sourceId === source._id && scan.result === "clean")) return null;
    return source;
  },
});
