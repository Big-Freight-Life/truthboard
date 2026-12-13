import type { EgressOptions, EgressResponse } from "@truthboard/egress";
import { sha256Hex, validateGenericHttpsUrl } from "@truthboard/core";
import { MAX_SOURCE_BYTES, MAX_STORED_CHARS, FETCH_TIMEOUT_MS, MAX_REDIRECTS } from "./sourceLimits";

type Egress = (url: string, options?: EgressOptions) => Promise<EgressResponse>;
type IngestionResult = { status: "ingested"; text: string; snapshotHash: string } | { status: "failed" | "unreadable"; message: string };

const FAILURE_MESSAGES: Record<string, string> = {
  invalid_url: "That link is not a valid public HTTPS address.", ip_literal_host: "Links to IP addresses are blocked for safety.",
  host_not_allowlisted: "That destination is blocked for safety.", dns_failed: "The page could not be reached. Check the link and try again.",
  blocked_address: "That destination is blocked for safety.", redirect_invalid: "The page redirected to an address that is blocked for safety.",
  too_many_redirects: "The page redirected too many times. Try another link.", request_failed: "The page could not be reached. Check the link and try again.",
  timeout: "The page took too long to respond. Try again later.", response_too_large: "The page is too large to import.",
  invalid_options: "The page could not be safely requested.",
};

const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "object", "template"]);
const BLOCK_ELEMENTS = new Set([
  "br", "p", "div", "li", "ul", "ol", "dl", "dt", "dd", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "header", "footer",
  "nav", "main", "aside", "table", "tr", "blockquote", "pre", "hr", "figure", "figcaption", "form", "fieldset", "details", "summary", "address",
]);
const CELL_ELEMENTS = new Set(["td", "th"]);
const NAMED_ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** Decodes every entity exactly once in a single pass, so `&amp;lt;` stays `&lt;` and can never become markup. */
function decodeEntities(text: string): string {
  return text.replace(/&(?:#(\d{1,8})|#x([0-9a-f]{1,6})|(nbsp|amp|lt|gt|quot|apos));/giu, (_match, decimal?: string, hex?: string, name?: string) => {
    if (name) return NAMED_ENTITIES[name.toLowerCase()]!;
    const codePoint = decimal !== undefined ? Number(decimal) : Number.parseInt(hex!, 16);
    const unusable = codePoint < 32 || (codePoint >= 0x7f && codePoint < 0xa0) || (codePoint >= 0xd800 && codePoint <= 0xdfff) || codePoint > 0x10ffff;
    return unusable ? "" : String.fromCodePoint(codePoint);
  });
}

/** Lowercases ASCII only, so indexes stay aligned with the original string (full Unicode lowercasing can change length). */
const asciiLower = (text: string): string => text.replace(/[A-Z]/gu, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

/** Index of the `>` that closes a tag starting at `from`, ignoring `>` inside quoted attribute values. -1 if there is none. */
function findTagEnd(html: string, from: number): number {
  let quote = "";
  for (let i = from; i < html.length; i++) {
    const c = html[i]!;
    if (quote) { if (c === quote) quote = ""; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === ">") return i;
  }
  return -1;
}

/**
 * Index of the next `</name` that really closes the element: the name must be followed by whitespace, `/` or `>`, so
 * `</scripture>` does not close a `<script>`. Linear: each search resumes after the previous candidate.
 */
function findClosingTag(lower: string, name: string, from: number): number {
  const needle = `</${name}`;
  let at = lower.indexOf(needle, from);
  while (at !== -1) {
    const next = lower.charCodeAt(at + needle.length);
    if (Number.isNaN(next) || next === 62 || next === 47 || next === 32 || (next >= 9 && next <= 13)) return at;
    at = lower.indexOf(needle, at + needle.length);
  }
  return -1;
}

const isTagStart = (code: number): boolean => (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 47 || code === 33 || code === 63;

/**
 * Plain text from HTML in one linear pass over the input, so a hostile page cannot make it run long (a backtracking
 * regex pipeline took minutes on a 1 MiB page of unclosed tags). Scripts, styles, comments and other active or hidden
 * content are dropped, an unterminated tag, comment or raw-text element drops the rest of the page, and the result never
 * contains markup.
 */
export function extractPlainText(html: string): string {
  const lower = asciiLower(html);
  const chunks: string[] = [];
  let pos = 0;
  while (pos < html.length) {
    const lt = html.indexOf("<", pos);
    if (lt === -1) { chunks.push(html.slice(pos)); break; }
    chunks.push(html.slice(pos, lt));
    if (!isTagStart(html.charCodeAt(lt + 1))) { chunks.push("<"); pos = lt + 1; continue; }
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      if (end === -1) break;
      chunks.push(" ");
      pos = end + 3;
      continue;
    }
    const end = findTagEnd(html, lt + 1);
    if (end === -1) break;
    const match = /^<(\/?)([a-z][a-z0-9]*)/u.exec(lower.slice(lt, Math.min(end, lt + 40)));
    pos = end + 1;
    if (!match) continue;
    const closing = match[1] === "/";
    const name = match[2]!;
    if (!closing && RAW_TEXT_ELEMENTS.has(name)) {
      if (html[end - 1] !== "/") {
        const close = findClosingTag(lower, name, pos);
        const closeEnd = close === -1 ? -1 : findTagEnd(html, close + 2);
        if (closeEnd === -1) break;
        pos = closeEnd + 1;
      }
      chunks.push(" ");
    } else if (BLOCK_ELEMENTS.has(name)) chunks.push("\n\n");
    else if (CELL_ELEMENTS.has(name)) chunks.push(" ");
  }
  return decodeEntities(chunks.join(""))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, " ")
    .replace(/[ \t\r]+/gu, " ")
    .replace(/ *\n */gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

function header(headers: EgressResponse["headers"], name: string): string | undefined {
  const pair = Object.entries(headers).find(([key]) => key.toLowerCase() === name);
  const value = pair?.[1];
  return Array.isArray(value) ? value[0] : value;
}

export async function fetchAndExtract(egress: Egress, url: string): Promise<IngestionResult> {
  const valid = validateGenericHttpsUrl(url);
  if (!valid.ok) return { status: "failed", message: "That link is not a valid public HTTPS address." };
  try {
    const response = await egress(valid.url, { maxBytes: MAX_SOURCE_BYTES, timeoutMs: FETCH_TIMEOUT_MS, maxRedirects: MAX_REDIRECTS });
    if (response.status < 200 || response.status >= 300) return { status: "failed", message: response.status >= 500 ? "The page is temporarily unavailable. Try again later." : "The page could not be opened. Check that it is public and try again." };
    const type = (header(response.headers, "content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (type !== "text/html" && type !== "text/plain") return { status: "unreadable", message: "This link is not a readable text page. Try a public HTML or plain text page." };
    const text = type === "text/html" ? extractPlainText(response.bodyText) : response.bodyText.trim();
    if (!text) return { status: "unreadable", message: "This page contained no readable text. Try another public HTTPS page." };
    if (text.length > MAX_STORED_CHARS) return { status: "failed", message: "The readable text is too large to import." };
    return { status: "ingested", text, snapshotHash: sha256Hex(text) };
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error && typeof error.code === "string" ? error.code : "request_failed";
    return { status: "failed", message: FAILURE_MESSAGES[code] ?? FAILURE_MESSAGES.request_failed! };
  }
}
