import { createTextParser, detectDocumentType, type ParseCode } from "../../packages/documents/src/index";
import { sha256Hex } from "@truthboard/core";
import { DOCUMENT_PARSE_TIMEOUT_MS, MAX_DOCUMENT_BYTES, MAX_DOCUMENT_CHARS, MAX_DOCUMENT_PAGES } from "./documentLimits";

export type ParsedDocument = { status: "ingested"; text: string; snapshotHash: string } | { status: "failed" | "unreadable"; code: ParseCode };

export function findOpenTicket<T extends { consumedAt?: number; expiresAt: number }>(tickets: T[], now: number): T | undefined {
  return tickets.find((ticket) => ticket.consumedAt === undefined && ticket.expiresAt > now);
}

export async function consumeOpenTicket<T extends { consumedAt?: number; expiresAt: number }>(tickets: T[], now: number, consume: (ticket: T) => Promise<void>): Promise<T | undefined> {
  const ticket = findOpenTicket(tickets, now);
  if (!ticket) return undefined;
  await consume(ticket);
  return ticket;
}

export async function withinUploadSize(size: number | undefined, maxBytes: number, deleteObject: () => Promise<void>): Promise<boolean> {
  if (size === undefined || size > maxBytes) {
    if (size !== undefined) await deleteObject();
    return false;
  }
  return true;
}

export function isCurrentDocumentSource(source: { candidateId: string; kind: string; status: string; fetchGeneration?: number } | null, candidateId: string, generation: number): boolean {
  return source !== null && source.candidateId === candidateId && source.kind === "document" && source.status === "pending" && source.fetchGeneration === generation;
}

export async function parseDocument(bytes: Uint8Array): Promise<ParsedDocument> {
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) return { status: "failed", code: "too_large" };
  const type = detectDocumentType(bytes);
  if (type === "unsupported") return { status: "unreadable", code: "unsupported_type" };
  const result = await createTextParser().parse(bytes, { maxBytes: MAX_DOCUMENT_BYTES, maxCharacters: MAX_DOCUMENT_CHARS, maxPages: MAX_DOCUMENT_PAGES, timeoutMs: DOCUMENT_PARSE_TIMEOUT_MS });
  if (!result.ok) return { status: result.code === "empty" || result.code === "unsupported_type" || result.code === "binary" ? "unreadable" : "failed", code: result.code };
  return { status: "ingested", text: result.text, snapshotHash: sha256Hex(result.text) };
}

/** Keep user input as inert metadata: drop controls, path pieces and leading dots, then truncate by code points. */
export function sanitizeOriginalName(input: string): string {
  const pieces = input.split(/[\\/]/u);
  const rawLeaf = pieces[pieces.length - 1] ?? "";
  const leaf = rawLeaf.replace(/[\u0000-\u001f\u007f-\u009f]/gu, "").replace(/^\.+/u, "").trim();
  const safe = Array.from(leaf).slice(0, 120).join("");
  return safe || "document";
}

export function extensionHint(fileName: string): "markdown" | "text" | "pdf" | undefined {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  if (lower.endsWith(".txt")) return "text";
  if (lower.endsWith(".pdf")) return "pdf";
  return undefined;
}
