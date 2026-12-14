import { describe, expect, it } from "vitest";
import {
  CONSENT_POINTS,
  CONSENT_VERSION,
  companyNameKey,
  companyNameProblem,
  MAX_COMPANY_NAME_LENGTH,
  consentInForce,
  profileProblem,
  readyForEmployers,
  type ConsentRecord,
} from "../src/consent";

const allOn = { age: true, score: true, reveal: true, human: true } as const;
const record = (over: Partial<ConsentRecord> = {}): ConsentRecord => ({ version: CONSENT_VERSION, acceptedAt: 1, points: { ...allOn }, ...over });

describe("consentInForce", () => {
  it("holds only for the current version with every point on", () => {
    expect(consentInForce(record())).toBe(true);
  });

  it("is not in force when there is no record", () => {
    expect(consentInForce(undefined)).toBe(false);
    expect(consentInForce(null)).toBe(false);
  });

  it("is not in force for an older or different version (hidden until re-accepted)", () => {
    expect(consentInForce(record({ version: "0.9" }))).toBe(false);
    expect(consentInForce(record(), "2.0")).toBe(false);
    expect(consentInForce(record({ version: "2.0" }), "2.0")).toBe(true);
  });

  it("is not in force when any single point is off", () => {
    for (const point of CONSENT_POINTS) {
      expect(consentInForce(record({ points: { ...allOn, [point]: false } })), point).toBe(false);
    }
  });

  it("names exactly the four points of the consent text", () => {
    expect([...CONSENT_POINTS]).toEqual(["age", "score", "reveal", "human"]);
  });
});

describe("readyForEmployers", () => {
  it("needs consent in force and the publication-rights attestation", () => {
    expect(readyForEmployers({ consent: record(), rightsAttestedAt: 5 })).toBe(true);
    expect(readyForEmployers({ consent: record(), rightsAttestedAt: undefined })).toBe(false);
    expect(readyForEmployers({ consent: record({ version: "0.1" }), rightsAttestedAt: 5 })).toBe(false);
    expect(readyForEmployers({ consent: undefined, rightsAttestedAt: 5 })).toBe(false);
  });
});

describe("companyNameKey", () => {
  it("matches case-insensitively after NFKC normalization and trimming", () => {
    expect(companyNameKey("  Acme Corp  ")).toBe("acme corp");
    expect(companyNameKey("ACME CORP")).toBe(companyNameKey("acme corp"));
    // Full-width letters and the "ﬁ" ligature fold under NFKC.
    expect(companyNameKey("ＡＣＭＥ")).toBe("acme");
    expect(companyNameKey("Unifi")).toBe(companyNameKey("Uniﬁ"));
  });

  it("keeps different names apart", () => {
    expect(companyNameKey("Acme")).not.toBe(companyNameKey("Acme Corp"));
  });
});

describe("profileProblem", () => {
  const ok = { name: "Jordan Example", linkedinUrl: "https://www.linkedin.com/in/jordan-example", bio: "" };

  it("accepts a name, a LinkedIn profile link and an optional short bio", () => {
    expect(profileProblem(ok)).toBeNull();
    expect(profileProblem({ ...ok, linkedinUrl: "https://linkedin.com/in/jordan/", bio: "x".repeat(280) })).toBeNull();
  });

  it("refuses a blank or over-long name", () => {
    expect(profileProblem({ ...ok, name: "   " })).toBe("invalid_name");
    expect(profileProblem({ ...ok, name: "x".repeat(101) })).toBe("invalid_name");
  });

  it("refuses anything that is not an https LinkedIn profile link", () => {
    for (const linkedinUrl of ["", "http://www.linkedin.com/in/a", "https://www.linkedin.com/company/a", "https://evil.example/in/a", "https://www.linkedin.com/in/a b", "https://www.linkedin.com/in/a?x=1", "https://www.linkedin.com.evil.example/in/a"]) {
      expect(profileProblem({ ...ok, linkedinUrl }), linkedinUrl).toBe("invalid_linkedin");
    }
  });

  it("refuses a bio over 280 characters, counted in code points", () => {
    expect(profileProblem({ ...ok, bio: "🚀".repeat(280) })).toBeNull();
    expect(profileProblem({ ...ok, bio: "🚀".repeat(281) })).toBe("invalid_bio");
  });
});

describe("companyNameKey (invisible characters and spacing)", () => {
  it("ignores zero-width and other default-ignorable characters and collapses inner spacing", () => {
    expect(companyNameKey("Ac​me")).toBe("acme");
    expect(companyNameKey("Acme    Corp")).toBe("acme corp");
  });
  it("is empty for a name with no visible text", () => {
    expect(companyNameKey(" ​⁠ ")).toBe("");
  });
});

describe("companyNameProblem", () => {
  it("refuses an empty, invisible-only or over-long name and accepts a normal one", () => {
    expect(companyNameProblem("")).toBe("invalid_company_name");
    expect(companyNameProblem("​")).toBe("invalid_company_name");
    expect(companyNameProblem("x".repeat(MAX_COMPANY_NAME_LENGTH + 1))).toBe("invalid_company_name");
    expect(companyNameProblem("😀".repeat(MAX_COMPANY_NAME_LENGTH))).toBeNull();
    expect(companyNameProblem(" Acme ")).toBeNull();
  });
});

describe("profileProblem (invisible names)", () => {
  it("refuses a name with no visible text", () => {
    expect(profileProblem({ name: "​​", linkedinUrl: "https://www.linkedin.com/in/someone", bio: "" })).toBe("invalid_name");
  });
});
