import { describe, expect, test } from "vitest";
import {
  ACCOUNT_NAME_MAX,
  CLOSURE_GRACE_DAYS,
  DEFAULT_SESSION_HOURS,
  DEFAULT_SECURITY_POLICY,
  EXPORT_FRESH_DAYS,
  PASSKEY_NAME_MAX,
  SESSION_HOURS,
  accountNameProblem,
  canRevealRole,
  cleanAccountName,
  cleanDeviceLabel,
  cleanPasskeyName,
  closureEffectiveAt,
  closureNameMatches,
  deviceLabel,
  exportFresh,
  isSessionHours,
  policyGaps,
  securityPolicyProblem,
  sessionExpired,
} from "../src/accountSecurity";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe("session length (AC1)", () => {
  test("offers 8 hours, 1 day, 7 days and 30 days, 7 days by default", () => {
    expect(SESSION_HOURS).toEqual([8, 24, 168, 720]);
    expect(DEFAULT_SESSION_HOURS).toBe(168);
    expect(DEFAULT_SECURITY_POLICY).toEqual({ requireTwoStep: false, sessionHours: 168, domainOnly: false });
    for (const h of SESSION_HOURS) expect(isSessionHours(h)).toBe(true);
    for (const h of [0, 1, 12, 167, 169, 721, 8.5, Number.NaN, "8", null]) expect(isSessionHours(h), String(h)).toBe(false);
  });

  test("a session ends once it is older than the session length, to the millisecond", () => {
    const started = 1_000_000;
    expect(sessionExpired(started, 8, started + 8 * HOUR)).toBe(false);
    expect(sessionExpired(started, 8, started + 8 * HOUR + 1)).toBe(true);
    expect(sessionExpired(started, 720, started + 30 * DAY - 1)).toBe(false);
  });

  test("fails closed: an unusable start time, a start in the future or an unknown length ends the session", () => {
    const now = 10 * DAY;
    expect(sessionExpired(Number.NaN, 168, now)).toBe(true);
    expect(sessionExpired(-1, 168, now)).toBe(true);
    // Before the epoch, even when the clock is early enough that the age alone wouldn't end it.
    expect(sessionExpired(-1, 8, 0)).toBe(true);
    expect(sessionExpired(now + 6 * 60_000, 168, now)).toBe(true);
    expect(sessionExpired(now - HOUR, 13, now)).toBe(true);
    expect(sessionExpired(now - HOUR, Number.NaN, now)).toBe(true);
  });

  test("a start a few seconds ahead of the server's clock is tolerated", () => {
    const now = 10 * DAY;
    expect(sessionExpired(now + 30_000, 8, now)).toBe(false);
  });
});

describe("the security policy (AC1)", () => {
  test("only Admins and Recruiters can reveal", () => {
    expect(canRevealRole("admin")).toBe(true);
    expect(canRevealRole("recruiter")).toBe(true);
    expect(canRevealRole("hiring_manager")).toBe(false);
    expect(canRevealRole("viewer")).toBe(false);
  });

  test("nobody has a gap under the default policy", () => {
    expect(policyGaps(DEFAULT_SECURITY_POLICY, { role: "admin", twoStep: false, email: null }, null)).toEqual([]);
  });

  test("two-step is required only of people who can reveal", () => {
    const policy = { ...DEFAULT_SECURITY_POLICY, requireTwoStep: true };
    expect(policyGaps(policy, { role: "admin", twoStep: false, email: "a@acme.com" }, "acme.com")).toEqual(["two_step_off"]);
    expect(policyGaps(policy, { role: "recruiter", twoStep: false, email: "a@acme.com" }, "acme.com")).toEqual(["two_step_off"]);
    expect(policyGaps(policy, { role: "recruiter", twoStep: true, email: "a@acme.com" }, "acme.com")).toEqual([]);
    expect(policyGaps(policy, { role: "hiring_manager", twoStep: false, email: "a@acme.com" }, "acme.com")).toEqual([]);
  });

  test("domain-only sign-in needs a work email at exactly the verified domain", () => {
    const policy = { ...DEFAULT_SECURITY_POLICY, domainOnly: true };
    const gaps = (email: string | null) => policyGaps(policy, { role: "hiring_manager", twoStep: false, email }, "acme.com");
    expect(gaps("sam@acme.com")).toEqual([]);
    expect(gaps("SAM@ACME.COM")).toEqual([]);
    // The domain is after the last @: a quoted local part may hold one of its own.
    expect(gaps('"sam@home"@acme.com')).toEqual([]);
    for (const email of ["sam@mail.acme.com", "sam@acme.com.evil.com", "sam@notacme.com", "sam@gmail.com", "acme.com", "", null]) {
      expect(gaps(email), String(email)).toEqual(["email_off_domain"]);
    }
  });

  test("domain-only with no domain to compare against fails closed", () => {
    const policy = { ...DEFAULT_SECURITY_POLICY, domainOnly: true };
    expect(policyGaps(policy, { role: "admin", twoStep: true, email: "sam@acme.com" }, null)).toEqual(["email_off_domain"]);
  });

  test("lists every gap", () => {
    const policy = { requireTwoStep: true, sessionHours: 8, domainOnly: true };
    expect(policyGaps(policy, { role: "admin", twoStep: false, email: "sam@gmail.com" }, "acme.com")).toEqual(["two_step_off", "email_off_domain"]);
  });

  test("a policy needs a known session length, and domain-only needs a verified domain", () => {
    expect(securityPolicyProblem({ requireTwoStep: true, sessionHours: 24, domainOnly: true }, { domainVerified: true })).toBeNull();
    expect(securityPolicyProblem({ requireTwoStep: false, sessionHours: 12, domainOnly: false }, { domainVerified: true })).toBe("session_length_invalid");
    expect(securityPolicyProblem({ requireTwoStep: false, sessionHours: 24, domainOnly: true }, { domainVerified: false })).toBe("domain_unverified");
    expect(securityPolicyProblem({ requireTwoStep: "yes", sessionHours: 24, domainOnly: false } as never, { domainVerified: true })).toBe("invalid_request");
  });
});

describe("company closure (AC1)", () => {
  test("takes effect 14 days after it is scheduled", () => {
    expect(CLOSURE_GRACE_DAYS).toBe(14);
    expect(closureEffectiveAt(1_000)).toBe(1_000 + 14 * DAY);
  });

  test("needs an export from the last 30 days", () => {
    const now = 100 * DAY;
    expect(EXPORT_FRESH_DAYS).toBe(30);
    expect(exportFresh(now - 30 * DAY, now)).toBe(true);
    expect(exportFresh(now - 30 * DAY - 1, now)).toBe(false);
    expect(exportFresh(null, now)).toBe(false);
    expect(exportFresh(now + DAY, now)).toBe(false);
  });

  test("the typed name matches the company's name, ignoring case, spacing and width", () => {
    expect(closureNameMatches("Acme Robotics", "Acme Robotics")).toBe(true);
    expect(closureNameMatches("  acme   robotics ", "Acme Robotics")).toBe(true);
    expect(closureNameMatches("ＡＣＭＥ Robotics", "Acme Robotics")).toBe(true);
    expect(closureNameMatches("Acme", "Acme Robotics")).toBe(false);
    expect(closureNameMatches("Acme Robotic", "Acme Robotics")).toBe(false);
    expect(closureNameMatches("", "")).toBe(false);
    expect(closureNameMatches("   ", "   ")).toBe(false);
    expect(closureNameMatches("Acme​Robotics", "AcmeRobotics")).toBe(false);
  });
});

describe("your name (AC1)", () => {
  test("is trimmed, normalized and kept to 80 characters", () => {
    expect(ACCOUNT_NAME_MAX).toBe(80);
    expect(cleanAccountName("  Sam   Rivera ")).toBe("Sam Rivera");
    expect(cleanAccountName("Ｓａｍ")).toBe("Sam");
    expect(accountNameProblem("Sam Rivera")).toBeNull();
    expect(accountNameProblem("Nguyễn Văn An")).toBeNull();
    expect(accountNameProblem("é".repeat(80))).toBeNull();
    expect(accountNameProblem("é".repeat(81))).toBe("name_too_long");
    expect(accountNameProblem("   ")).toBe("name_required");
    expect(accountNameProblem("")).toBe("name_required");
  });

  test("refuses hidden, control and direction characters", () => {
    for (const name of ["Sam​Rivera", "Sam‮Rivera", "Sam\nRivera", "Sam\u0007", "ㅤ", "Sam Rivera"]) {
      expect(accountNameProblem(name), JSON.stringify(name)).toBe("name_characters");
    }
  });
});

describe("device labels (AC1)", () => {
  test("names the browser and system from a user agent", () => {
    expect(deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")).toBe("Chrome on macOS");
    expect(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0")).toBe("Edge on Windows");
    expect(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1")).toBe("Safari on iPhone");
    expect(deviceLabel("Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0")).toBe("Firefox on Linux");
    expect(deviceLabel("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36")).toBe("Chrome on Android");
    expect(deviceLabel("")).toBe("A browser");
    expect(deviceLabel(undefined)).toBe("A browser");
  });

  test("the server keeps only a label from the known list, whatever it is sent", () => {
    expect(cleanDeviceLabel("Chrome on macOS")).toBe("Chrome on macOS");
    expect(cleanDeviceLabel("A browser")).toBe("A browser");
    for (const label of ["Evil <script>", "Chrome on macOS ", "x".repeat(500), "", 42, null, "Chrome on Mars"]) {
      expect(cleanDeviceLabel(label), String(label)).toBe("A browser");
    }
  });
});

describe("passkey names from the provider (AC1 review)", () => {
  test("keeps an ordinary name as it is", () => {
    expect(cleanPasskeyName("Work laptop")).toBe("Work laptop");
  });
  test("removes hidden and control characters and collapses spaces", () => {
    expect(cleanPasskeyName("Work\u200b\u202e  laptop\u0007\n")).toBe("Work laptop");
    expect(cleanPasskeyName("\uFF37ork")).toBe("Work");
  });
  test(`keeps at most ${PASSKEY_NAME_MAX} characters, counting an emoji as one`, () => {
    expect(PASSKEY_NAME_MAX).toBe(80);
    expect(cleanPasskeyName("a".repeat(81))).toBe("a".repeat(80));
    expect(cleanPasskeyName("a".repeat(80))).toBe("a".repeat(80));
    expect(Array.from(cleanPasskeyName("😀".repeat(100)))).toHaveLength(80);
    expect(cleanPasskeyName(`${"a".repeat(79)} b`)).toBe("a".repeat(79));
  });
  test("names an empty, hidden-only or non-text name Passkey", () => {
    for (const raw of ["", "  ", "\u200b\u200b", null, 42, undefined]) expect(cleanPasskeyName(raw)).toBe("Passkey");
  });
});
