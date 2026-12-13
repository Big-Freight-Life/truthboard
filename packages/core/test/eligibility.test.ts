import { describe, expect, it } from "vitest";
import {
  decideEligibility,
  type Applicability,
  type EligibilityInput,
  type GeoPoint,
  type Location,
  type PrerequisiteEvidence,
} from "../src/eligibility";

const now = new Date("2026-11-05T00:00:00Z");
const pt = (state: string, ids: string[] = [], country = "US"): GeoPoint => ({
  country,
  state,
  localities: { status: "resolved", ids },
});
const unknownPt = (state: string): GeoPoint => ({ country: "US", state, localities: { status: "unknown" } });
const loc = (...points: GeoPoint[]): Location => ({ resolution: "resolved", points });
const applicability: Applicability = {
  version: "a1",
  reviewedStates: { TX: [], CA: [], NY: ["NYC", "NYS_COUNTY"], WA: [] },
};
const ev = (over: Partial<PrerequisiteEvidence> = {}): PrerequisiteEvidence => ({
  name: "notice",
  scopeKey: "US-TX",
  candidateId: "k1",
  jobId: null,
  version: "1",
  revision: 1,
  satisfied: true,
  effectiveFrom: new Date("2026-01-01T00:00:00Z"),
  expiresAt: null,
  ...over,
});
const notice = (subject: "candidate" | "global" | "job" | "pair" = "candidate", extra: object = {}) => ({
  name: "notice",
  version: "1",
  subject,
  ...extra,
});
const signedOff = {
  US: { version: "fed-1", prerequisites: [] },
  "US-TX": { version: "tx-1", prerequisites: [notice()] },
};
const input = (over: Partial<EligibilityInput> = {}): EligibilityInput => ({
  candidateId: "k1",
  jobId: "j1",
  activity: "display",
  candidate: loc(pt("TX")),
  job: loc(pt("TX")),
  employerNexus: loc(pt("TX")),
  applicability,
  signedOff,
  evidence: [ev()],
  now,
  ...over,
});
/** Every denial must set allowed:false (and null rulesVersion/nextExpiry), never just carry reasons. */
const reasons = (over: Partial<EligibilityInput>) => {
  const d = decideEligibility(input(over));
  expect(d.allowed, `allowed must be ${d.reasons.length === 0} when reasons are ${JSON.stringify(d.reasons)}`).toBe(d.reasons.length === 0);
  if (!d.allowed) {
    expect(d.rulesVersion).toBeNull();
    expect(d.nextExpiry).toBeNull();
  }
  return d.reasons;
};

describe("baseline and binding", () => {
  it("allows a signed-off jurisdiction with satisfied scoped prerequisites", () => {
    const d = decideEligibility(input());
    expect(d).toMatchObject({ allowed: true, reasons: [], candidateId: "k1", jobId: "j1", activity: "display" });
    expect(d.rulesVersion).toMatch(/^[0-9a-f]{16}$/);
    expect(d.nextExpiry).toBeNull();
  });
  it("always requires the federal baseline, and evaluates its prerequisites", () => {
    expect(reasons({ signedOff: { "US-TX": signedOff["US-TX"] } })).toContain("jurisdiction_not_signed_off:US");
    const fed = { ...signedOff, US: { version: "fed-1", prerequisites: [{ name: "fcra", version: "1", subject: "global" as const }] } };
    expect(reasons({ signedOff: fed })).toEqual(["prerequisite_missing:fcra@US"]);
    const ok = decideEligibility(input({ signedOff: fed, evidence: [ev(), ev({ name: "fcra", scopeKey: "US", candidateId: null })] }));
    expect(ok.allowed).toBe(true);
  });
  it("changes the rules fingerprint when a rule or applicability version changes", () => {
    const a = decideEligibility(input());
    const b = decideEligibility(input({ signedOff: { ...signedOff, "US-TX": { ...signedOff["US-TX"], version: "tx-2" } } }));
    const c = decideEligibility(input({ applicability: { ...applicability, version: "a2" } }));
    expect(new Set([a.rulesVersion, b.rulesVersion, c.rulesVersion]).size).toBe(3);
  });
  it("rejects an invalid now", () => {
    expect(reasons({ now: new Date("nope") })).toEqual(["invalid_now"]);
  });
  it("binds the decision to the candidate, job and activity", () => {
    expect(decideEligibility(input({ activity: "reveal", jobId: "j9" }))).toMatchObject({ candidateId: "k1", jobId: "j9", activity: "reveal" });
  });
});

describe("the rules fingerprint identifies WHICH jurisdictions and versions applied", () => {
  const twoStates = {
    US: { version: "fed-1", prerequisites: [] },
    "US-TX": { version: "v1", prerequisites: [] },
    "US-CA": { version: "v1", prerequisites: [] },
  };
  const all = (state: string) => ({ candidate: loc(pt(state)), job: loc(pt(state)), employerNexus: loc(pt(state)), signedOff: twoStates, evidence: [] });
  it("different jurisdictions that reuse the same version label get different fingerprints", () => {
    const tx = decideEligibility(input(all("TX")));
    const ca = decideEligibility(input(all("CA")));
    expect(tx.allowed && ca.allowed).toBe(true);
    expect(tx.rulesVersion).not.toBe(ca.rulesVersion);
  });
  it("version labels containing the old delimiters cannot make two rule sets share a fingerprint", () => {
    const withVersions = (fed: string, tx: string) =>
      decideEligibility(input({ ...all("TX"), signedOff: { ...twoStates, US: { version: fed, prerequisites: [] }, "US-TX": { version: tx, prerequisites: [] } } }));
    const a = withVersions("fed-1|US-TX=tx-2", "tx-1");
    const b = withVersions("fed-1", "tx-2|US-TX=tx-1");
    expect(a.allowed && b.allowed).toBe(true);
    expect(a.rulesVersion).not.toBe(b.rulesVersion);
    const c = withVersions('fed-1","US-TX","tx-2', "tx-1");
    expect(new Set([a.rulesVersion, b.rulesVersion, c.rulesVersion]).size).toBe(3);
  });
  it("the applicability version is part of the fingerprint and cannot be traded against a rule version", () => {
    const base = all("TX");
    const a = decideEligibility(input({ ...base, applicability: { ...input(base).applicability, version: "a|US=fed-1" } }));
    const b = decideEligibility(input({ ...base, applicability: { ...input(base).applicability, version: "a" } }));
    expect(a.rulesVersion).not.toBe(b.rulesVersion);
  });
  it("a change to the FEDERAL baseline version changes the fingerprint", () => {
    const a = decideEligibility(input(all("TX")));
    const b = decideEligibility(input({ ...all("TX"), signedOff: { ...twoStates, US: { version: "fed-2", prerequisites: [] } } }));
    expect(a.rulesVersion).not.toBe(b.rulesVersion);
  });
  it("evidence at revision zero is accepted", () => {
    expect(decideEligibility(input({ evidence: [ev({ revision: 0 })] })).allowed).toBe(true);
  });
});

describe("a denial really denies", () => {
  it("every kind of denial returns allowed:false with no fingerprint and no expiry", () => {
    const denied = [
      input({ now: new Date("nope") }),
      input({ job: { resolution: "unresolved" } }),
      input({ job: loc(pt("FL")) }),
      input({ job: loc(pt("WA")) }),
      input({ evidence: [] }),
      input({ evidence: [ev({ expiresAt: new Date("2026-01-01T00:00:00Z") })] }),
      input({ signedOff: { "US-TX": signedOff["US-TX"] } }),
    ];
    for (const i of denied) {
      expect(decideEligibility(i)).toMatchObject({ allowed: false, rulesVersion: null, nextExpiry: null });
      expect(decideEligibility(i).reasons.length).toBeGreaterThan(0);
    }
  });
  it("an allowed decision has allowed:true, no reasons and a fingerprint", () => {
    expect(decideEligibility(input())).toMatchObject({ allowed: true, reasons: [] });
  });
});

describe("location resolution and coverage fail closed", () => {
  it("denies unresolved and conflicting locations for the candidate, job or employer nexus", () => {
    const tag = { candidate: "candidate", job: "job", employerNexus: "nexus" } as const;
    for (const label of ["candidate", "job", "employerNexus"] as const) {
      expect(reasons({ [label]: { resolution: "unresolved" } })).toContain(`location_unresolved:${tag[label]}`);
      expect(reasons({ [label]: { resolution: "conflicting" } })).toContain(`location_conflicting:${tag[label]}`);
    }
  });
  it("denies an empty point list, non-U.S. country and invalid state", () => {
    expect(reasons({ job: loc() })).toContain("location_empty:job");
    expect(reasons({ candidate: loc(pt("TX", [], "CA")) })).toContain("non_us_location:candidate");
    expect(reasons({ job: loc(pt("ON")) })).toContain("invalid_state:job");
  });
  it("denies a state whose coverage counsel has not reviewed, even if it is a valid state", () => {
    expect(reasons({ job: loc(pt("FL")) })).toContain("coverage_unreviewed:US-FL");
  });
  it("requires every state of a multi-location or remote role, and the employer nexus", () => {
    expect(reasons({ job: loc(pt("TX"), pt("CA")) })).toContain("jurisdiction_not_signed_off:US-CA");
    expect(reasons({ employerNexus: loc(pt("CA")) })).toContain("jurisdiction_not_signed_off:US-CA");
  });
  it("denies a state that is reviewed but not signed off (phased launch)", () => {
    expect(reasons({ job: loc(pt("WA")) })).toContain("jurisdiction_not_signed_off:US-WA");
  });
});

describe("localities with their own rules", () => {
  const ny = { ...signedOff, "US-NY": { version: "ny-1", prerequisites: [] } };
  const nycRules = { version: "nyc-1", prerequisites: [{ name: "bias_audit", version: "2026", subject: "global" as const }] };
  const audit = (over: Partial<PrerequisiteEvidence> = {}) =>
    ev({ name: "bias_audit", scopeKey: "US-NY-NYC", candidateId: null, version: "2026", expiresAt: new Date("2027-01-01T00:00:00Z"), ...over });

  it("an unknown locality in a state that has locality rules is denied; in one that has none it is fine", () => {
    expect(reasons({ signedOff: ny, job: loc(unknownPt("NY")) })).toContain("locality_unknown:US-NY");
    expect(decideEligibility(input({ job: loc(unknownPt("TX")) })).allowed).toBe(true);
  });
  it("a point resolved outside every rule-bearing locality needs only the state", () => {
    const d = decideEligibility(input({ signedOff: ny, candidate: loc(pt("NY")), job: loc(pt("NY")), employerNexus: loc(pt("NY")), evidence: [] }));
    expect(d.allowed).toBe(true);
  });
  it("a canonical locality id requires that locality to be signed off", () => {
    expect(reasons({ signedOff: ny, job: loc(pt("NY", ["NYC"])) })).toContain("jurisdiction_not_signed_off:US-NY-NYC");
  });
  it("a non-canonical or unlisted locality id is denied, never ignored", () => {
    expect(reasons({ signedOff: ny, job: loc(pt("NY", ["New York City"])) })).toContain("locality_invalid:US-NY");
    expect(reasons({ job: loc(pt("TX", ["AUSTIN"])) })).toContain("locality_invalid:US-TX");
  });
  it("a point in overlapping localities requires every one of them", () => {
    const both = { ...ny, "US-NY-NYC": nycRules };
    const r = reasons({ signedOff: both, job: loc(pt("NY", ["NYC", "NYS_COUNTY"])), evidence: [ev(), audit()] });
    expect(r).toContain("jurisdiction_not_signed_off:US-NY-NYS_COUNTY");
    const all = { ...both, "US-NY-NYS_COUNTY": { version: "c-1", prerequisites: [] } };
    expect(decideEligibility(input({ signedOff: all, job: loc(pt("NY", ["NYC", "NYS_COUNTY"])), evidence: [ev(), audit()] })).allowed).toBe(true);
  });
  it("a signed-off locality with its prerequisites is allowed and reports the expiry", () => {
    const d = decideEligibility(input({ signedOff: { ...ny, "US-NY-NYC": nycRules }, job: loc(pt("NY", ["NYC"])), evidence: [ev(), audit()] }));
    expect(d.allowed).toBe(true);
    expect(d.nextExpiry).toEqual(new Date("2027-01-01T00:00:00Z"));
  });
});

describe("conditional applicability is per obligation, within one jurisdiction", () => {
  const ny = { ...signedOff, "US-NY": { version: "ny-1", prerequisites: [] } };
  const rule = (name: string, triggeredBy: ("candidate" | "job" | "nexus")[]) => ({ name, version: "1", subject: "global" as const, triggeredBy });
  const nyc = {
    version: "nyc-1",
    prerequisites: [rule("audit_a", ["candidate"]), rule("audit_b", ["job"]), rule("audit_c", ["nexus"])],
  };
  const signed = { ...ny, "US-NY-NYC": nyc };
  const evid = (name: string) => ev({ name, scopeKey: "US-NY-NYC", candidateId: null });
  const tx = loc(pt("TX"));
  const inNyc = loc(pt("NY", ["NYC"]));

  it("only the obligations whose trigger location touches the jurisdiction are required", () => {
    expect(reasons({ signedOff: signed, candidate: inNyc, job: tx, employerNexus: tx, evidence: [ev()] })).toEqual(["prerequisite_missing:audit_a@US-NY-NYC"]);
    expect(reasons({ signedOff: signed, candidate: tx, job: inNyc, employerNexus: tx, evidence: [ev()] })).toEqual(["prerequisite_missing:audit_b@US-NY-NYC"]);
    expect(reasons({ signedOff: signed, candidate: tx, job: tx, employerNexus: inNyc, evidence: [ev()] })).toEqual(["prerequisite_missing:audit_c@US-NY-NYC"]);
  });
  it("satisfying only the triggered obligation is enough; the untriggered ones are not needed", () => {
    expect(decideEligibility(input({ signedOff: signed, candidate: tx, job: inNyc, employerNexus: tx, evidence: [ev(), evid("audit_b")] })).allowed).toBe(true);
    expect(decideEligibility(input({ signedOff: signed, candidate: inNyc, job: tx, employerNexus: tx, evidence: [ev(), evid("audit_a")] })).allowed).toBe(true);
  });
  it("touching the jurisdiction through several locations requires each corresponding obligation", () => {
    expect(
      reasons({ signedOff: signed, candidate: inNyc, job: inNyc, employerNexus: tx, evidence: [ev()] }),
    ).toEqual(["prerequisite_missing:audit_a@US-NY-NYC", "prerequisite_missing:audit_b@US-NY-NYC"]);
  });
  describe("an obligation triggered by SEVERAL locations applies if ANY of them touches the jurisdiction", () => {
    const either = { ...ny, "US-NY-NYC": { version: "nyc-1", prerequisites: [rule("audit_ab", ["candidate", "job"])] } };
    const miss = ["prerequisite_missing:audit_ab@US-NY-NYC"];
    it("candidate only, job only, and both all require it", () => {
      expect(reasons({ signedOff: either, candidate: inNyc, job: tx, employerNexus: tx, evidence: [ev()] })).toEqual(miss);
      expect(reasons({ signedOff: either, candidate: tx, job: inNyc, employerNexus: tx, evidence: [ev()] })).toEqual(miss);
      expect(reasons({ signedOff: either, candidate: inNyc, job: inNyc, employerNexus: tx, evidence: [ev()] })).toEqual(miss);
    });
    it("neither (only the employer nexus touches it) does not require it", () => {
      expect(decideEligibility(input({ signedOff: either, candidate: tx, job: tx, employerNexus: inNyc, evidence: [ev()] })).allowed).toBe(true);
    });
  });
  it("an obligation without triggeredBy applies through any location", () => {
    const any = { ...ny, "US-NY-NYC": { version: "nyc-1", prerequisites: [{ name: "audit_x", version: "1", subject: "global" as const }] } };
    for (const where of ["candidate", "job", "employerNexus"] as const) {
      expect(reasons({ signedOff: any, [where]: inNyc, evidence: [ev()] }), where).toEqual(["prerequisite_missing:audit_x@US-NY-NYC"]);
    }
  });
  it("sign-off is required whenever the jurisdiction is touched, even if no obligation is triggered", () => {
    expect(reasons({ job: loc(pt("CA")), evidence: [ev()] })).toContain("jurisdiction_not_signed_off:US-CA");
    expect(reasons({ employerNexus: loc(pt("CA")) })).toContain("jurisdiction_not_signed_off:US-CA");
  });
  it("a prerequisite limited to some activities is skipped for others", () => {
    const rules = { ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice("candidate", { activities: ["evaluate", "display"] })] } };
    expect(decideEligibility(input({ signedOff: rules, activity: "reveal", evidence: [] })).allowed).toBe(true);
    expect(reasons({ signedOff: rules, activity: "evaluate", evidence: [] })).toEqual(["prerequisite_missing:notice@US-TX"]);
    expect(reasons({ signedOff: rules, activity: "display", evidence: [] })).toEqual(["prerequisite_missing:notice@US-TX"]);
  });
});

describe("prerequisite evidence is scoped, versioned, effective, unexpired and authoritative", () => {
  const tag = "notice@US-TX";
  it("missing evidence is denied", () => {
    expect(reasons({ evidence: [] })).toEqual([`prerequisite_missing:${tag}`]);
  });
  it("evidence for another candidate, scope or name does not satisfy it", () => {
    expect(reasons({ evidence: [ev({ candidateId: "k2" })] })).toEqual([`prerequisite_missing:${tag}`]);
    expect(reasons({ evidence: [ev({ scopeKey: "US-CA" })] })).toEqual([`prerequisite_missing:${tag}`]);
    expect(reasons({ evidence: [ev({ name: "other" })] })).toEqual([`prerequisite_missing:${tag}`]);
  });
  it("one piece of evidence cannot satisfy two different requirements", () => {
    const two = { ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice(), { name: "consent", version: "1", subject: "candidate" as const }] } };
    expect(reasons({ signedOff: two })).toEqual(["prerequisite_missing:consent@US-TX"]);
  });
  it("subject kinds: global, job, and pair (the pair needs BOTH the candidate and the job to match)", () => {
    const rules = (subject: "global" | "job" | "pair") => ({ ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice(subject)] } });
    const miss = [`prerequisite_missing:${tag}`];
    expect(decideEligibility(input({ signedOff: rules("global"), evidence: [ev({ candidateId: null })] })).allowed).toBe(true);
    expect(reasons({ signedOff: rules("global"), evidence: [ev()] })).toEqual(miss);
    expect(decideEligibility(input({ signedOff: rules("job"), evidence: [ev({ candidateId: null, jobId: "j1" })] })).allowed).toBe(true);
    expect(reasons({ signedOff: rules("job"), evidence: [ev({ candidateId: null, jobId: "j2" })] })).toEqual(miss);
    expect(decideEligibility(input({ signedOff: rules("pair"), evidence: [ev({ jobId: "j1" })] })).allowed).toBe(true);
    expect(reasons({ signedOff: rules("pair"), evidence: [ev({ jobId: "j2" })] })).toEqual(miss);
    expect(reasons({ signedOff: rules("pair"), evidence: [ev({ candidateId: "k2", jobId: "j1" })] })).toEqual(miss);
    expect(reasons({ signedOff: rules("pair"), evidence: [ev({ candidateId: null, jobId: "j1" })] })).toEqual(miss);
  });
  describe("each subject constraint is enforced on its own (every other field valid)", () => {
    const rules = (subject: "global" | "candidate" | "job" | "pair") => ({ ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice(subject)] } });
    const miss = [`prerequisite_missing:${tag}`];
    it("global evidence must have BOTH ids null: job-scoped, candidate-scoped and pair evidence do not satisfy it", () => {
      expect(reasons({ signedOff: rules("global"), evidence: [ev({ candidateId: null, jobId: "j1" })] })).toEqual(miss);
      expect(reasons({ signedOff: rules("global"), evidence: [ev({ candidateId: "k1", jobId: null })] })).toEqual(miss);
      expect(reasons({ signedOff: rules("global"), evidence: [ev({ candidateId: "k1", jobId: "j1" })] })).toEqual(miss);
    });
    it("candidate evidence must have a null job: pair evidence for the same candidate does not satisfy it", () => {
      expect(reasons({ signedOff: rules("candidate"), evidence: [ev({ candidateId: "k1", jobId: "j1" })] })).toEqual(miss);
      expect(reasons({ signedOff: rules("candidate"), evidence: [ev({ candidateId: null, jobId: null })] })).toEqual(miss);
    });
    it("job evidence must have a null candidate: pair evidence for the same job does not satisfy it", () => {
      expect(reasons({ signedOff: rules("job"), evidence: [ev({ candidateId: "k1", jobId: "j1" })] })).toEqual(miss);
      expect(reasons({ signedOff: rules("job"), evidence: [ev({ candidateId: null, jobId: null })] })).toEqual(miss);
    });
  });
  it("a different obligation version, or unsatisfied evidence, is denied", () => {
    expect(reasons({ evidence: [ev({ version: "0" })] })).toEqual([`prerequisite_version_mismatch:${tag}`]);
    expect(reasons({ evidence: [ev({ satisfied: false })] })).toEqual([`prerequisite_unsatisfied:${tag}`]);
  });
  it("a waiting period (future effectiveFrom) is denied until it passes", () => {
    const e = ev({ effectiveFrom: new Date("2026-11-19T00:00:00Z") });
    expect(reasons({ evidence: [e] })).toEqual([`prerequisite_not_yet_effective:${tag}`]);
    expect(decideEligibility(input({ evidence: [e], now: new Date("2026-11-19T00:00:00Z") })).allowed).toBe(true);
  });
  it("expired evidence is denied: strictly before now and exactly at now", () => {
    expect(reasons({ evidence: [ev({ expiresAt: new Date("2026-11-04T00:00:00Z") })] })).toEqual([`prerequisite_expired:${tag}`]);
    expect(reasons({ evidence: [ev({ expiresAt: now })] })).toEqual([`prerequisite_expired:${tag}`]);
    expect(decideEligibility(input({ evidence: [ev({ expiresAt: new Date("2026-11-05T00:00:01Z") })] })).allowed).toBe(true);
  });
  it("an invalid timestamp or revision is denied, never treated as valid", () => {
    expect(reasons({ evidence: [ev({ expiresAt: new Date("nope") })] })).toEqual([`prerequisite_invalid_timestamp:${tag}`]);
    expect(reasons({ evidence: [ev({ effectiveFrom: new Date("nope") })] })).toEqual([`prerequisite_invalid_timestamp:${tag}`]);
    for (const revision of [-1, 1.5, NaN, 2 ** 53]) {
      expect(reasons({ evidence: [ev({ revision })] }), String(revision)).toEqual([`prerequisite_invalid_revision:${tag}`]);
    }
  });

  describe("the highest revision is authoritative: later revocation supersedes earlier satisfaction", () => {
    it("an older satisfied record plus a newer unsatisfied one is DENIED", () => {
      expect(reasons({ evidence: [ev({ revision: 1 }), ev({ revision: 2, satisfied: false })] })).toEqual([`prerequisite_unsatisfied:${tag}`]);
      expect(reasons({ evidence: [ev({ revision: 2, satisfied: false }), ev({ revision: 1 })] })).toEqual([`prerequisite_unsatisfied:${tag}`]);
    });
    it("an older unsatisfied record plus a newer satisfied one is allowed", () => {
      expect(decideEligibility(input({ evidence: [ev({ revision: 1, satisfied: false }), ev({ revision: 2 })] })).allowed).toBe(true);
    });
    it("a newer record with an expired or not-yet-effective status wins over an older valid one", () => {
      expect(reasons({ evidence: [ev({ revision: 1 }), ev({ revision: 2, expiresAt: new Date("2026-01-01T00:00:00Z") })] })).toEqual([`prerequisite_expired:${tag}`]);
      expect(reasons({ evidence: [ev({ revision: 1 }), ev({ revision: 2, effectiveFrom: new Date("2027-01-01T00:00:00Z") })] })).toEqual([`prerequisite_not_yet_effective:${tag}`]);
    });
    it("a newer record for a different obligation version wins (and is judged on its own version)", () => {
      expect(reasons({ evidence: [ev({ revision: 1 }), ev({ revision: 2, version: "2" })] })).toEqual([`prerequisite_version_mismatch:${tag}`]);
    });
    it("identical duplicates at the same top revision are fine", () => {
      expect(decideEligibility(input({ evidence: [ev({ revision: 2 }), ev({ revision: 2 })] })).allowed).toBe(true);
    });
    describe("two records at the same top revision that differ in exactly ONE field are a conflict, in either order", () => {
      const conflict = [`prerequisite_conflicting_records:${tag}`];
      const dated = new Date("2027-01-01T00:00:00Z");
      const cases: [string, Partial<PrerequisiteEvidence>, Partial<PrerequisiteEvidence>][] = [
        ["obligation version", {}, { version: "2" }],
        ["satisfied", {}, { satisfied: false }],
        ["effectiveFrom", {}, { effectiveFrom: new Date("2026-02-01T00:00:00Z") }],
        ["expiresAt: null versus a date", {}, { expiresAt: dated }],
        ["expiresAt: two different dates", { expiresAt: dated }, { expiresAt: new Date("2027-02-01T00:00:00Z") }],
      ];
      for (const [name, a, b] of cases) {
        it(`differs only in ${name}`, () => {
          expect(reasons({ evidence: [ev({ revision: 2, ...a }), ev({ revision: 2, ...b })] })).toEqual(conflict);
          expect(reasons({ evidence: [ev({ revision: 2, ...b }), ev({ revision: 2, ...a })] })).toEqual(conflict);
        });
      }
    });
  });

  it("reports the EARLIEST expiry among the requirements' authoritative evidence", () => {
    const two = { ...signedOff, "US-TX": { version: "tx-1", prerequisites: [notice(), { name: "consent", version: "1", subject: "candidate" as const }] } };
    const soon = new Date("2026-12-01T00:00:00Z");
    const later = new Date("2027-06-01T00:00:00Z");
    const a = decideEligibility(input({ signedOff: two, evidence: [ev({ expiresAt: soon }), ev({ name: "consent", expiresAt: later })] }));
    const b = decideEligibility(input({ signedOff: two, evidence: [ev({ expiresAt: later }), ev({ name: "consent", expiresAt: soon })] }));
    expect(a.nextExpiry).toEqual(soon);
    expect(b.nextExpiry).toEqual(soon);
  });
});
