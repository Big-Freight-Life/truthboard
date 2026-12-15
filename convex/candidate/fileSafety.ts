import { detectDocumentType } from "../../packages/documents/src/index";
import { assertStandInAllowed, realIssuerConfigured } from "../identity/authProviders";
import { isLoopbackUrl } from "../authz/e2eSeed";
import { MAX_DOCUMENT_BYTES } from "./documentLimits";

/**
 * (FS1) File safety for candidate uploads: the size limit, type sniffing and the malware-scanning step.
 *
 * CONTRACT (published before the implementation):
 *  - Size: an upload larger than `maxUploadBytes()` is refused and its stored original deleted in the same call that
 *    registers it, before anything reads it. The limit is the hard ceiling (`MAX_DOCUMENT_BYTES`) until AG1's max file
 *    size exists; then the lower of the two applies. TODO(AG1).
 *  - Type: decided by the file's bytes, never its name. Supported content is plain text (UTF-8) and PDF. A name that
 *    claims a supported type the bytes don't match (`cv.pdf` holding text, `notes.txt` holding a PDF) is refused as
 *    `type_mismatch`; a name with no known extension is judged by its bytes alone. Anything else (archives, images,
 *    executables, binary) is `unsupported_type`. A refused file is deleted.
 *  - Scanning: a registered upload is quarantined until a scanner reports it clean: never parsed, never read into
 *    excerpts, never served (no URL is ever minted for a stored file). `infected` deletes the original. With no scanner
 *    configured, or a scanner error, the file stays quarantined and the candidate is told it is waiting for a safety
 *    check: uploads fail closed.
 *  - The fake scanner (`fakeScanner`) runs only on a local test deployment: `TRUTHBOARD_FAKE_SCANNER=1`, no real
 *    identity issuer, the stand-in allowed, and a loopback deployment URL, the same gates as the e2e seed. Everywhere
 *    else `configuredScanner` returns null. TODO(OPS1, DK1): a real scanner adapter, reached through packages/egress,
 *    chosen by the operator (which scanner self-hosters use is an open question), and a re-screen of files left
 *    quarantined while no scanner was configured.
 *  - Every scan is recorded in `fileScans` (source, file, scanner, result, at); the parser refuses a file without a
 *    clean scan of that same stored file.
 */

export type UploadType = "text" | "markdown" | "pdf";
export type TypeCheck = { ok: true; type: UploadType } | { ok: false; code: "unsupported_type" | "type_mismatch" };
export type ScanVerdict = { result: "clean" } | { result: "infected"; signature: string };
export interface FileScanner {
  readonly name: string;
  scan(bytes: Uint8Array): Promise<ScanVerdict>;
}
/** What a scan row records: a verdict, or why there was none. */
export type ScanResult = "clean" | "infected" | "unavailable" | "error";

export const FAKE_SCANNER_ENV = "TRUTHBOARD_FAKE_SCANNER";
/** The fake scanner's name in `fileScans`. */
export const FAKE_SCANNER_NAME = "fake";
/** The scanner name recorded when none is configured. */
export const NO_SCANNER = "none";

/** The largest upload accepted, in bytes. TODO(AG1): the lower of this and AG1's max file size. */
export function maxUploadBytes(): number {
  return MAX_DOCUMENT_BYTES;
}

/** The supported type a file name claims by its extension, or null: a name that claims nothing is judged by its bytes. */
function claimedType(fileName: string): UploadType | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "markdown";
  if (lower.endsWith(".txt")) return "text";
  if (lower.endsWith(".pdf")) return "pdf";
  return null;
}

/** The type an upload's bytes show, checked against the type its name claims. */
export function checkUploadType(bytes: Uint8Array, fileName: string): TypeCheck {
  const sniffed = detectDocumentType(bytes);
  if (sniffed === "unsupported") return { ok: false, code: "unsupported_type" };
  const claimed = claimedType(fileName);
  if (claimed === null) return { ok: true, type: sniffed };
  // Markdown is text: the name chooses between the two, never between text and PDF.
  const claimedFamily = claimed === "pdf" ? "pdf" : "text";
  if (claimedFamily !== sniffed) return { ok: false, code: "type_mismatch" };
  return { ok: true, type: claimed };
}

/** The scanner this deployment uses, or null (uploads stay quarantined). */
export function configuredScanner(env: Record<string, string | undefined>): FileScanner | null {
  if (env[FAKE_SCANNER_ENV] !== "1") return null;
  // The fake scanner shares the e2e seed's gates: a local deployment, no real issuer, the stand-in allowed.
  if (realIssuerConfigured(env)) return null;
  try { assertStandInAllowed(env); } catch { return null; }
  if (!isLoopbackUrl(env.CONVEX_CLOUD_URL)) return null;
  return fakeScanner;
}

const EICAR_MARKER = "EICAR-STANDARD-ANTIVIRUS-TEST-FILE";

/** TEST AND LOCAL ONLY: flags the EICAR test string as infected, everything else clean. */
export const fakeScanner: FileScanner = Object.freeze({
  name: FAKE_SCANNER_NAME,
  async scan(bytes: Uint8Array): Promise<ScanVerdict> {
    const text = new TextDecoder("latin1").decode(bytes);
    return text.includes(EICAR_MARKER) ? { result: "infected", signature: "EICAR-Test-File" } : { result: "clean" };
  },
});

/** What screening decided for one upload's bytes. */
export type Screening =
  | { outcome: "refused"; code: "too_large" | "unsupported_type" | "type_mismatch" }
  | { outcome: "clean"; type: UploadType; scanner: string }
  | { outcome: "infected"; scanner: string; signature: string }
  | { outcome: "waiting"; scanner: string; result: "unavailable" | "error" };

const MAX_SIGNATURE = 120;
/** A scanner's signature is external text: keep a short, plain label. */
function plainSignature(value: unknown): string {
  const plain = (typeof value === "string" ? value : "").replace(/[^A-Za-z0-9._:/ -]+/g, " ").replace(/\s+/g, " ").trim();
  return plain.slice(0, MAX_SIGNATURE).trim() || "unnamed";
}

/**
 * Screens one upload's bytes: size, then type, then the scanner. Refused files never reach the scanner; with no scanner
 * or a scanner error the file waits (quarantined). A scanner's signature is external text: kept to a short, plain label.
 */
export async function screenUpload(bytes: Uint8Array, fileName: string, scanner: FileScanner | null): Promise<Screening> {
  if (bytes.byteLength > maxUploadBytes()) return { outcome: "refused", code: "too_large" };
  const type = checkUploadType(bytes, fileName);
  if (!type.ok) return { outcome: "refused", code: type.code };
  if (!scanner) return { outcome: "waiting", scanner: NO_SCANNER, result: "unavailable" };
  let verdict: unknown;
  try { verdict = await scanner.scan(bytes); } catch { return { outcome: "waiting", scanner: scanner.name, result: "error" }; }
  const result = (verdict as { result?: unknown } | null)?.result;
  if (result === "clean") return { outcome: "clean", type: type.type, scanner: scanner.name };
  if (result === "infected") return { outcome: "infected", scanner: scanner.name, signature: plainSignature((verdict as { signature?: unknown }).signature) };
  return { outcome: "waiting", scanner: scanner.name, result: "error" };
}
