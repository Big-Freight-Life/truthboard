export type DocumentType = "text" | "markdown" | "pdf" | "unsupported";
export type ParseCode = "unsupported_type" | "binary" | "empty" | "too_large" | "too_many_pages" | "encrypted" | "corrupt" | "timeout" | "parser_unavailable";
export type ParseLimits = { maxBytes: number; maxCharacters: number; maxPages: number; timeoutMs: number };
export type ParseResult = { ok: true; text: string; pageCount?: number } | { ok: false; code: ParseCode };
export interface DocumentParser { parse(bytes: Uint8Array, limits: ParseLimits): Promise<ParseResult> }

export function detectDocumentType(bytes: Uint8Array): DocumentType {
  if (bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) return "pdf";
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return "unsupported";
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\0")) return "unsupported";
    return "text";
  } catch { return "unsupported"; }
}

export function createTextParser(pdfAdapter?: DocumentParser): DocumentParser {
  return {
    async parse(bytes, limits) {
      if (bytes.byteLength > limits.maxBytes) return { ok: false, code: "too_large" };
      const type = detectDocumentType(bytes);
      if (type === "pdf") return pdfAdapter ? pdfAdapter.parse(bytes, limits) : { ok: false, code: "parser_unavailable" };
      if (type !== "text") return { ok: false, code: "unsupported_type" };
      let text: string;
      try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
      catch { return { ok: false, code: "binary" }; }
      let clean = "";
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if (code === 13) { clean += "\n"; if (text.charCodeAt(i + 1) === 10) i++; }
        else if (code === 9 || code === 10 || code >= 32 && code !== 127 && !(code >= 0x80 && code <= 0x9f)) clean += text[i];
      }
      clean = clean.trim();
      if (!clean) return { ok: false, code: "empty" };
      if (clean.length > limits.maxCharacters) return { ok: false, code: "too_large" };
      return { ok: true, text: clean };
    },
  };
}
