import { describe, expect, it } from "vitest";
import {
  COMPANY_INDUSTRIES,
  COMPANY_SIZES,
  HQ_STATES,
  INVITE_ROLES,
  INVITE_TTL_MS,
  MAX_COMPANY_MESSAGE,
  MAX_PENDING_INVITES,
  MAX_REVIEW_REPLY,
  VERIFY_TOKEN_PREFIX,
  WELL_KNOWN_VERIFY_PATH,
  companyMessage,
  companyProfileProblem,
  emailDomain,
  emailMatchesDomain,
  inviteProblem,
  invitationLive,
  isFreeEmailDomain,
  normalizeDomain,
  reviewReplyProblem,
  txtRecordsVerify,
  validWebsite,
  verificationHost,
  wellKnownVerifies,
} from "../src/company";

const profile = { name: "Northwind Analytics", domain: "northwind.example", website: "", industry: "Technology", size: "11–50", city: "Austin", state: "TX" };

describe("company domain", () => {
  it("accepts a bare domain, lower-cased and trimmed, and refuses schemes, paths, ports, IPs and malformed labels", () => {
    expect(normalizeDomain("  NorthWind.Example ")).toBe("northwind.example");
    expect(normalizeDomain("sub.northwind.co.uk")).toBe("sub.northwind.co.uk");
    for (const bad of ["https://northwind.example", "northwind.example/jobs", "northwind.example:443", "localhost", "-north.example", "north-.example", "north..example", "10.0.0.1", "north wind.example", "", "a".repeat(64) + ".example", "x.y" + ".z".repeat(130)]) {
      expect(normalizeDomain(bad), bad).toBeNull();
    }
  });

  it("knows the common free email domains, case-insensitively", () => {
    for (const d of ["gmail.com", "GMAIL.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "proton.me", "aol.com", "googlemail.com"]) expect(isFreeEmailDomain(d), d).toBe(true);
    expect(isFreeEmailDomain("northwind.example")).toBe(false);
  });

  it("knows the large ISP and regional free email domains too", () => {
    for (const d of ["att.net", "comcast.net", "sbcglobal.net", "verizon.net", "yahoo.co.uk", "hotmail.co.uk", "outlook.co.uk", "web.de", "gmx.com", "mail.ru"]) {
      expect(isFreeEmailDomain(d), d).toBe(true);
    }
  });

  it("takes an email's domain and matches it to a company domain exactly (no subdomain or suffix match)", () => {
    expect(emailDomain(" Sam@NorthWind.Example ")).toBe("northwind.example");
    expect(emailDomain("not-an-email")).toBeNull();
    // A space in the local part, or a second @, is not a work email.
    expect(emailDomain("sam smith@northwind.example")).toBeNull();
    expect(emailDomain("sam@evil.example@northwind.example")).toBeNull();
    expect(emailMatchesDomain("sam@northwind.example", "northwind.example")).toBe(true);
    expect(emailMatchesDomain("sam@eu.northwind.example", "northwind.example")).toBe(false);
    expect(emailMatchesDomain("sam@evilnorthwind.example", "northwind.example")).toBe(false);
    expect(emailMatchesDomain(null, "northwind.example")).toBe(false);
  });

  it("accepts an empty website or an https URL only", () => {
    expect(validWebsite("")).toBe(true);
    expect(validWebsite("https://northwind.example/about")).toBe(true);
    expect(validWebsite("http://northwind.example")).toBe(false);
    expect(validWebsite("javascript:alert(1)")).toBe(false);
  });
});

describe("company profile", () => {
  it("accepts a complete profile and names the first problem otherwise", () => {
    expect(companyProfileProblem(profile)).toBeNull();
    expect(companyProfileProblem({ ...profile, name: " ​ " })).toBe("name_required");
    expect(companyProfileProblem({ ...profile, name: "x".repeat(81) })).toBe("name_too_long");
    expect(companyProfileProblem({ ...profile, domain: "https://x.example" })).toBe("invalid_domain");
    expect(companyProfileProblem({ ...profile, domain: "gmail.com" })).toBe("free_email_domain");
    expect(companyProfileProblem({ ...profile, website: "http://x.example" })).toBe("invalid_website");
    expect(companyProfileProblem({ ...profile, industry: "Mining" })).toBe("invalid_details");
    expect(companyProfileProblem({ ...profile, size: "huge" })).toBe("invalid_details");
    expect(companyProfileProblem({ ...profile, state: "ZZ" })).toBe("invalid_details");
    expect(companyProfileProblem({ ...profile, state: "PR" })).toBeNull();
    expect(companyProfileProblem({ ...profile, city: "  " })).toBe("invalid_details");
    expect(companyProfileProblem({ ...profile, city: "x".repeat(81) })).toBe("invalid_details");
  });

  it("uses the prototype's industry and size lists", () => {
    expect(COMPANY_INDUSTRIES).toContain("Technology");
    expect(COMPANY_INDUSTRIES.at(-1)).toBe("Other");
    expect(HQ_STATES).toHaveLength(56);
    expect(COMPANY_SIZES).toEqual(["1–10", "11–50", "51–200", "201–500", "501–1,000", "1,001–5,000", "5,001+"]);
  });
});

describe("domain verification", () => {
  const token = `${VERIFY_TOKEN_PREFIX}0123456789abcdef`;
  it("checks the TXT record at _truthboard.<domain> and the well-known file", () => {
    expect(verificationHost("northwind.example")).toBe("_truthboard.northwind.example");
    expect(WELL_KNOWN_VERIFY_PATH).toBe("/.well-known/truthboard-verify.txt");
  });

  it("verifies only an exact record value, joining TXT chunks", () => {
    expect(txtRecordsVerify([["v=spf1 -all"], [token]], token)).toBe(true);
    expect(txtRecordsVerify([[token.slice(0, 10), token.slice(10)]], token)).toBe(true);
    expect(txtRecordsVerify([[` ${token} `]], token)).toBe(true);
    expect(txtRecordsVerify([[`${token}x`]], token)).toBe(false);
    expect(txtRecordsVerify([[token.toUpperCase()]], token)).toBe(false);
    expect(txtRecordsVerify([], token)).toBe(false);
    expect(txtRecordsVerify([[""]], "")).toBe(false);
  });

  it("verifies a well-known file whose first line is exactly the token", () => {
    expect(wellKnownVerifies(`${token}\n`, token)).toBe(true);
    expect(wellKnownVerifies(`${token}\r\n`, token)).toBe(true);
    expect(wellKnownVerifies(`<html>${token}</html>`, token)).toBe(false);
    expect(wellKnownVerifies(`other\n${token}`, token)).toBe(false);
    expect(wellKnownVerifies("", "")).toBe(false);
  });
});

describe("team invitations", () => {
  const base = { email: "lee@northwind.example", role: "recruiter", jobIds: [] as string[], companyDomain: "northwind.example" };
  it("accepts a work email at the company's domain with an invitable role", () => {
    expect(INVITE_ROLES).toEqual(["admin", "recruiter", "hiring_manager"]);
    expect(inviteProblem(base)).toBeNull();
    expect(inviteProblem({ ...base, role: "admin" })).toBeNull();
  });

  it("refuses another domain, a malformed email, an unknown role, and a hiring manager without a job", () => {
    expect(inviteProblem({ ...base, email: "lee@gmail.com" })).toBe("email_wrong_domain");
    expect(inviteProblem({ ...base, email: "lee@eu.northwind.example" })).toBe("email_wrong_domain");
    expect(inviteProblem({ ...base, email: "lee" })).toBe("invalid_email");
    expect(inviteProblem({ ...base, role: "viewer" })).toBe("invalid_role");
    expect(inviteProblem({ ...base, role: "hiring_manager" })).toBe("job_required");
    expect(inviteProblem({ ...base, role: "hiring_manager", jobIds: ["j1"] })).toBeNull();
  });

  it("caps pending invitations and reviewer replies", () => {
    expect(MAX_PENDING_INVITES).toBe(100);
    expect(MAX_REVIEW_REPLY).toBe(2000);
    expect(reviewReplyProblem("  ")).toBe("reply_required");
    expect(reviewReplyProblem("x".repeat(2001))).toBe("reply_too_long");
    expect(reviewReplyProblem("We are a registered company.")).toBeNull();
  });
});

describe("invitation expiry and the operator's message to a company", () => {
  it("keeps an invitation live for 14 days from sending, and only while pending", () => {
    expect(INVITE_TTL_MS).toBe(14 * 24 * 60 * 60 * 1000);
    const sent = 1_000;
    const row = { status: "pending", expiresAt: sent + INVITE_TTL_MS };
    expect(invitationLive(row, sent)).toBe(true);
    expect(invitationLive(row, sent + INVITE_TTL_MS - 1)).toBe(true);
    expect(invitationLive(row, sent + INVITE_TTL_MS)).toBe(false);
    expect(invitationLive({ ...row, status: "cancelled" }, sent)).toBe(false);
  });

  it("takes the visible text of an optional message, none when blank, and refuses an over-long one", () => {
    expect(companyMessage(undefined)).toEqual({ message: null });
    expect(companyMessage(" \u200b ")).toEqual({ message: null });
    expect(companyMessage("  Please share your registration.  ")).toEqual({ message: "Please share your registration." });
    expect(companyMessage("é".repeat(MAX_COMPANY_MESSAGE))).toEqual({ message: "é".repeat(MAX_COMPANY_MESSAGE) });
    expect(companyMessage("x".repeat(MAX_COMPANY_MESSAGE + 1))).toEqual({ problem: "message_too_long" });
  });
});
