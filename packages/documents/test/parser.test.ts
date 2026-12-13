import { describe, expect, it } from "vitest";
import { detectDocumentType, createTextParser, type DocumentParser } from "../src/index";
const bytes = (value: string) => new TextEncoder().encode(value);
const limits = { maxBytes: 10 * 1024 * 1024, maxCharacters: 10 * 1024 * 1024, maxPages: 50, timeoutMs: 30000 };
describe("document parser", () => {
  it("detects PDF bytes and rejects binary, zip, NUL and invalid UTF-8", () => {
    expect(detectDocumentType(bytes("%PDF-1.7"))).toBe("pdf");
    for (const data of [new Uint8Array([0x50, 0x4b, 3, 4]), new Uint8Array([0x4d, 0x5a, 0, 0]), new Uint8Array([65, 0, 66]), new Uint8Array([0xc3, 0x28])]) expect(detectDocumentType(data)).toBe("unsupported");
  });
  it("strictly decodes, strips BOM and controls, and normalizes newlines", async () => {
    expect(await createTextParser().parse(bytes("\uFEFF# Hello\r\nworld\u0007!"), limits)).toEqual({ ok: true, text: "# Hello\nworld!" });
    expect(await createTextParser().parse(new Uint8Array([0xff]), limits)).toEqual({ ok: false, code: "unsupported_type" });
  });
  it("routes PDFs through an injected parser or reports unavailable", async () => {
    expect(await createTextParser().parse(bytes("%PDF-1.7"), limits)).toEqual({ ok: false, code: "parser_unavailable" });
    const adapter: DocumentParser = { parse: async () => ({ ok: true, text: "pdf", pageCount: 1 }) };
    expect(await createTextParser(adapter).parse(bytes("%PDF-1.7"), limits)).toEqual({ ok: true, text: "pdf", pageCount: 1 });
  });
  it("rejects empty and over-limit content", async () => {
    expect(await createTextParser().parse(bytes(" \n "), { ...limits, maxCharacters: 3 })).toEqual({ ok: false, code: "empty" });
    expect(await createTextParser().parse(bytes("four"), { ...limits, maxCharacters: 3 })).toEqual({ ok: false, code: "too_large" });
    expect(await createTextParser().parse(bytes("four"), { ...limits, maxBytes: 3, maxCharacters: 100 })).toEqual({ ok: false, code: "too_large" });
  });
  it("treats HTML and Markdown syntax as inert text", async () => {
    expect(await createTextParser().parse(bytes("# Title\n<script>do not execute</script>"), limits)).toEqual({ ok: true, text: "# Title\n<script>do not execute</script>" });
  });
  it("parses hostile 10 MiB text in linear time", async () => {
    const payload = bytes("a".repeat(10 * 1024 * 1024)); const start = performance.now();
    expect((await createTextParser().parse(payload, limits)).ok).toBe(true);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
