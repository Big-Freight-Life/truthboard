import { assertStandInAllowed, realIssuerConfigured } from "../identity/authProviders";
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
  return 0;
}

/** The type an upload's bytes show, checked against the type its name claims. */
export function checkUploadType(_bytes: Uint8Array, _fileName: string): TypeCheck {
  return { ok: false, code: "unsupported_type" };
}

/** The scanner this deployment uses, or null (uploads stay quarantined). */
export function configuredScanner(_env: Record<string, string | undefined>): FileScanner | null {
  return null;
}

/** TEST AND LOCAL ONLY: flags the EICAR test string as infected, everything else clean. */
export const fakeScanner: FileScanner = {
  name: FAKE_SCANNER_NAME,
  async scan() {
    return { result: "infected", signature: "stub" };
  },
};

/** What screening decided for one upload's bytes. */
export type Screening =
  | { outcome: "refused"; code: "too_large" | "unsupported_type" | "type_mismatch" }
  | { outcome: "clean"; type: UploadType; scanner: string }
  | { outcome: "infected"; scanner: string; signature: string }
  | { outcome: "waiting"; scanner: string; result: "unavailable" | "error" };

/**
 * Screens one upload's bytes: size, then type, then the scanner. Refused files never reach the scanner; with no scanner
 * or a scanner error the file waits (quarantined). A scanner's signature is external text: kept to a short, plain label.
 */
export async function screenUpload(_bytes: Uint8Array, _fileName: string, _scanner: FileScanner | null): Promise<Screening> {
  return { outcome: "waiting", scanner: NO_SCANNER, result: "unavailable" };
}

// Kept for the implementation: the gates the fake scanner shares with the e2e seed.
void assertStandInAllowed;
void realIssuerConfigured;
void MAX_DOCUMENT_BYTES;
