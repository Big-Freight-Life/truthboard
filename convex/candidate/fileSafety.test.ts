import { describe, expect, it } from "vitest";
import { REAL_ISSUER_ENV, assertStandInAllowed } from "../identity/authProviders";
import { DEVELOPMENT_ISSUER } from "../identity/issuers.test-helper";
import { MAX_DOCUMENT_BYTES } from "./documentLimits";
import { FAKE_SCANNER_ENV, FAKE_SCANNER_NAME, NO_SCANNER, checkUploadType, configuredScanner, fakeScanner, maxUploadBytes, screenUpload, type FileScanner } from "./fileSafety";

const enc = (text: string) => new TextEncoder().encode(text);
const PDF = enc("%PDF-1.7\n1 0 obj\n");
const ZIP = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00, 0x04, 0x00]);
// The EICAR anti-malware test file: harmless, and every scanner flags it.
const EICAR = String.raw`X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*`;

/** The local test deployment the fake scanner is allowed on: the e2e seed's gates. */
const LOCAL = { [FAKE_SCANNER_ENV]: "1", TRUTHBOARD_STAND_IN_JWKS: "data:application/json;base64,e30=", CONVEX_CLOUD_URL: "http://127.0.0.1:3210" };

describe("FS1 size limit", () => {
  it("is the hard ceiling until AG1's max file size exists", () => {
    expect(maxUploadBytes()).toBe(MAX_DOCUMENT_BYTES);
  });
});

describe("FS1 type sniffing: the bytes decide, a name that disagrees is refused", () => {
  it("accepts text, Markdown and PDF whose names agree with their bytes", () => {
    expect(checkUploadType(enc("hello"), "notes.txt")).toEqual({ ok: true, type: "text" });
    expect(checkUploadType(enc("# hi"), "readme.md")).toEqual({ ok: true, type: "markdown" });
    expect(checkUploadType(enc("# hi"), "README.MARKDOWN")).toEqual({ ok: true, type: "markdown" });
    expect(checkUploadType(PDF, "CV.PDF")).toEqual({ ok: true, type: "pdf" });
  });

  it("judges a name with no supported extension by its bytes alone", () => {
    expect(checkUploadType(enc("plain words"), "notes")).toEqual({ ok: true, type: "text" });
    expect(checkUploadType(PDF, "scan")).toEqual({ ok: true, type: "pdf" });
    expect(checkUploadType(enc("plain words"), "notes.rtf")).toEqual({ ok: true, type: "text" });
  });

  it("refuses a name that claims a supported type the bytes don't match", () => {
    expect(checkUploadType(enc("not a pdf"), "cv.pdf")).toEqual({ ok: false, code: "type_mismatch" });
    expect(checkUploadType(PDF, "notes.txt")).toEqual({ ok: false, code: "type_mismatch" });
    expect(checkUploadType(PDF, "readme.md")).toEqual({ ok: false, code: "type_mismatch" });
  });

  it("refuses archives, images, executables and binary whatever the name", () => {
    for (const [bytes, name] of [[ZIP, "a.zip"], [ZIP, "a.txt"], [ZIP, "cv.docx"], [PNG, "photo.png"], [EXE, "notes.txt"], [enc("a\0b"), "a.txt"]] as const) {
      expect(checkUploadType(bytes, name)).toEqual({ ok: false, code: "unsupported_type" });
    }
  });
});

describe("FS1 scanner: the fake runs only on a local test deployment", () => {
  it("is null with nothing configured, so uploads fail closed", () => {
    expect(configuredScanner({})).toBeNull();
  });

  it("gives the fake scanner on a local test deployment", () => {
    expect(configuredScanner(LOCAL)).toBe(fakeScanner);
  });

  it("refuses the fake anywhere else: not opted in, a real issuer, no stand-in, a non-local URL", () => {
    expect(configuredScanner({ ...LOCAL, [FAKE_SCANNER_ENV]: "true" })).toBeNull();
    expect(configuredScanner({ ...LOCAL, [FAKE_SCANNER_ENV]: undefined })).toBeNull();
    expect(configuredScanner({ ...LOCAL, [REAL_ISSUER_ENV]: "https://issuer.example.com" })).toBeNull();
    // A development instance of the real provider: the stand-in is allowed beside it, the fake scanner is not.
    const development = { ...LOCAL, [REAL_ISSUER_ENV]: DEVELOPMENT_ISSUER };
    expect(() => assertStandInAllowed(development)).not.toThrow();
    expect(configuredScanner(development)).toBeNull();
    expect(configuredScanner({ ...LOCAL, TRUTHBOARD_STAND_IN_JWKS: undefined })).toBeNull();
    expect(configuredScanner({ ...LOCAL, CONVEX_CLOUD_URL: "https://happy-animal-123.convex.cloud" })).toBeNull();
    expect(configuredScanner({ ...LOCAL, CONVEX_CLOUD_URL: undefined })).toBeNull();
  });

  it("flags the EICAR test file, alone or inside other text, and passes everything else", async () => {
    expect(fakeScanner.name).toBe(FAKE_SCANNER_NAME);
    expect(await fakeScanner.scan(enc(EICAR))).toEqual({ result: "infected", signature: "EICAR-Test-File" });
    expect(await fakeScanner.scan(enc(`notes\n${EICAR}\nmore`))).toEqual({ result: "infected", signature: "EICAR-Test-File" });
    expect(await fakeScanner.scan(enc("I shipped the thing."))).toEqual({ result: "clean" });
    expect(await fakeScanner.scan(PDF)).toEqual({ result: "clean" });
  });
});

describe("FS1 screening: size, then type, then the scanner", () => {
  const scanned: Uint8Array[] = [];
  const counting: FileScanner = { name: "counting", async scan(bytes) { scanned.push(bytes); return { result: "clean" }; } };

  it("refuses an oversized or mistyped file without scanning it", async () => {
    scanned.length = 0;
    expect(await screenUpload(new Uint8Array(MAX_DOCUMENT_BYTES + 1).fill(97), "big.txt", counting)).toEqual({ outcome: "refused", code: "too_large" });
    expect(await screenUpload(enc("text"), "cv.pdf", counting)).toEqual({ outcome: "refused", code: "type_mismatch" });
    expect(await screenUpload(ZIP, "a.zip", counting)).toEqual({ outcome: "refused", code: "unsupported_type" });
    expect(scanned).toEqual([]);
  });

  it("passes a clean file with its sniffed type and the scanner's name", async () => {
    expect(await screenUpload(new Uint8Array(MAX_DOCUMENT_BYTES).fill(97), "max.txt", counting)).toEqual({ outcome: "clean", type: "text", scanner: "counting" });
    expect(await screenUpload(enc("# notes"), "n.md", fakeScanner)).toEqual({ outcome: "clean", type: "markdown", scanner: FAKE_SCANNER_NAME });
  });

  it("reports an infected file with a short, plain signature", async () => {
    expect(await screenUpload(enc(EICAR), "a.txt", fakeScanner)).toEqual({ outcome: "infected", scanner: FAKE_SCANNER_NAME, signature: "EICAR-Test-File" });
    const noisy: FileScanner = { name: "noisy", async scan() { return { result: "infected", signature: `Bad <script>\n${"x".repeat(300)}` }; } };
    const result = await screenUpload(enc("x"), "a.txt", noisy);
    expect(result).toMatchObject({ outcome: "infected", scanner: "noisy" });
    if (result.outcome === "infected") {
      expect(result.signature.length).toBeLessThanOrEqual(120);
      expect(result.signature).toMatch(/^[A-Za-z0-9._:/ -]+$/);
    }
  });

  it("waits (quarantined) with no scanner, after a scanner error, or on a malformed verdict", async () => {
    expect(await screenUpload(enc("x"), "a.txt", null)).toEqual({ outcome: "waiting", scanner: NO_SCANNER, result: "unavailable" });
    const broken: FileScanner = { name: "broken", async scan() { throw new Error("socket closed"); } };
    expect(await screenUpload(enc("x"), "a.txt", broken)).toEqual({ outcome: "waiting", scanner: "broken", result: "error" });
    const odd = { name: "odd", async scan() { return { result: "maybe" }; } } as unknown as FileScanner;
    expect(await screenUpload(enc("x"), "a.txt", odd)).toEqual({ outcome: "waiting", scanner: "odd", result: "error" });
  });
});
