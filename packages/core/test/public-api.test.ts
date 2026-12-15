import { describe, expect, it } from "vitest";
import * as api from "../src/index";

// Everything later plans and adapters are told to use must be importable from the package entry point.
const FUNCTIONS = [
  // scoring
  "buildDimensionSet", "normalizeWeights", "evidenceScore", "confidence",
  // evidence dates
  "resolveWorkDate", "addMonthsUTC", "recencyBand", "nextBoundary", "receiptDate", "validUntil",
  // versions
  "isVersion", "isGeneration", "assertVersion", "nextVersion",
  // evaluation
  "approvedInputSetHash", "selectValid", "publishDecision",
  // receipts
  "claimHash", "recordValidation", "approve", "reject", "withdraw", "invalidate", "reviseReceipt", "isScorable",
  // compliance
  "decideEligibility",
  // authorization
  "decideEmployerRead", "decideCandidateSelfAccess", "decideReveal",
  // evidence set and summary
  "checkApprovalCapacity", "evidenceSufficiency", "groupBySufficiency", "groupBySource", "selectHighlights", "vetSummary", "neutralOrder",
  // egress
  "isPublicIp", "pickPinnedAddress", "validateVideoUrl", "validateRedirect", "validateGenericHttpsUrl",
  // consent, profile and account (C4)
  "consentInForce", "readyForEmployers", "visibleText", "companyNameKey", "companyNameProblem", "profileProblem", "requestProblem",
  // company, verification and team (J1)
  "normalizeDomain", "isFreeEmailDomain", "emailDomain", "emailMatchesDomain", "validWebsite", "companyProfileProblem", "verificationHost",
  "txtRecordsVerify", "wellKnownVerifies", "inviteProblem", "reviewReplyProblem",
  // jobs, requirements, clarity check and weights (J2)
  "jobLocationLabel", "ratingsOnByDefault", "requirementBounds", "requirementKey", "personWording", "checkJobContent", "weightsProblem", "balancedWeights", "scaleWeights",
  "jobFindings", "publishProblems", "suggestRequirements",
  // the AI ratings switch (CP1)
  "showRatings", "ratingStatesOn", "stateRatingsOn", "pauseInForce", "ratingNote", "biasAuditRecord",
] as const;

const VALUES = ["CORE_DIMENSION_IDS", "CORE_DIMENSIONS", "BOUNDS", "US_STATE_CODES", "BLOCKED_IPV4_CIDRS", "BLOCKED_IPV6_CIDRS", "MAX_APPROVED_RECEIPTS", "MIN_RECEIPTS_BOUNDS",
  "CONSENT_VERSION", "CONSENT_POINTS", "NOTIFICATION_KINDS", "DEFAULT_NOTIFICATION_PREFS", "REQUEST_TYPES",
  "COMPANY_INDUSTRIES", "COMPANY_SIZES", "HQ_STATES", "FREE_EMAIL_DOMAINS", "VERIFY_TOKEN_PREFIX", "WELL_KNOWN_VERIFY_PATH", "INVITE_ROLES", "MAX_PENDING_INVITES",
  "JOB_LOCATIONS", "EMPLOYMENT_TYPES", "WORK_MODES", "PAY_PERIODS", "CLOSE_REASONS", "CORE_REQUIREMENTS", "REQUIREMENT_LIBRARY", "PERSON_RULES", "MAX_OWN_REQUIREMENTS", "OWN_TOTAL_MAX",
  "RATING_NOTE_MAX", "AUDITOR_MAX", "PAUSE_REASONS", "RATING_LOCATIONS"] as const;

describe("public API", () => {
  it("exports every function that adapters are required to use", () => {
    for (const name of FUNCTIONS) expect(typeof (api as Record<string, unknown>)[name], name).toBe("function");
  });
  it("exports the shared constants", () => {
    for (const name of VALUES) expect((api as Record<string, unknown>)[name], name).toBeDefined();
  });
  it("the version helpers work through the entry point", () => {
    expect(api.nextVersion(1, "x")).toBe(2);
    expect(() => api.nextVersion(Number.MAX_SAFE_INTEGER, "x")).toThrow(/exhausted/);
  });
});
