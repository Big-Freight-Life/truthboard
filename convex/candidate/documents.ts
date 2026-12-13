import { ConvexError, v } from "convex/values";
import { internalAction, internalQuery, mutation } from "../_generated/server";
import { internal } from "../_generated/api";
import { requireCandidate } from "../authz/candidate";
import { MAX_NEW_SOURCES_PER_DAY, MAX_SOURCES_PER_CANDIDATE } from "./sourceLimits";
import { DOCUMENT_FAILURE_MESSAGES, MAX_DOCUMENT_BYTES, MAX_OPEN_UPLOAD_TICKETS, UPLOAD_TICKET_TTL_MS } from "./documentLimits";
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
    if (!await withinUploadSize(metadata.size, MAX_DOCUMENT_BYTES, async () => { await ctx.storage.delete(storageId); })) return { status: "rejected" as const, reason: "file_too_large" as const };
    const duplicate = await ctx.db.query("sources").withIndex("by_storage", (q) => q.eq("storageId", storageId)).first();
    // A file already behind a source is never deleted here, whoever asks: it may be someone's evidence.
    if (duplicate) throw new ConvexError("storage_id_already_registered");
    const name = sanitizeOriginalName(fileName);
    const sourceId = await ctx.db.insert("sources", { candidateId, kind: "document", status: "pending", fetchGeneration: 1, fetchRequestedAt: now, storageId, contentHash: metadata.sha256, byteSize: metadata.size, originalName: name, documentType: extensionHint(name) ?? "text", createdAt: now });
    await ctx.scheduler.runAfter(0, internal.candidate.documents.parseSource, { candidateId, sourceId, generation: 1 });
    return { status: "pending" as const, sourceId };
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
    return source;
  },
});
