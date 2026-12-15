export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const MAX_DOCUMENT_CHARS = 500_000;
export const MAX_DOCUMENT_PAGES = 50;
export const DOCUMENT_PARSE_TIMEOUT_MS = 30_000;
export const UPLOAD_TICKET_TTL_MS = 60 * 60 * 1000;
export const MAX_OPEN_UPLOAD_TICKETS = 5;

export const DOCUMENT_FAILURE_MESSAGES = {
  unsupported_type: "This file type is not supported. Upload plain text, Markdown or PDF.",
  binary: "This file does not contain readable UTF-8 text.",
  empty: "This file contains no readable text.",
  too_large: "This file or its readable text is too large to import.",
  too_many_pages: "This PDF has too many pages to import.",
  encrypted: "Encrypted PDFs cannot be imported.",
  corrupt: "This file could not be read. Try another copy.",
  timeout: "This file took too long to parse. Try again later.",
  parser_unavailable: "PDF uploads are not available yet.",
  // FS1
  type_mismatch: "This file's content does not match its name. Upload plain text, Markdown or PDF.",
  infected: "This file did not pass the safety check and was deleted.",
} as const;

/** (FS1) Shown on an upload that is quarantined: no scanner has checked it yet. It stays private and unread. */
/** (FS1) The stored original was gone before it could be screened. */
export const ORIGINAL_MISSING_MESSAGE = "The original file could not be read.";
export const SCREENING_WAITING_MESSAGE = "Waiting for a safety check. The file stays private and is not read until it passes.";
