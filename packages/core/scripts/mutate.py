"""Mutation sweep: remove one protection at a time; every mutation MUST make a test ASSERTION fail.
Run from packages/core:
    python3 scripts/mutate.py              # run the sweep (self-tests the classifier first)
    python3 scripts/mutate.py --selftest   # classifier self-tests only
Before any mutation the UNMODIFIED suite must pass with a nonempty report; otherwise every mutation
would look "killed". Exit 1 if the baseline fails, any mutation survives, a pattern is not found, or a
run fails WITHOUT an assertion failure (a crash inside a test, an import/syntax error, a timeout or
missing results prove nothing).
"""
import json
import os
import pathlib
import subprocess
import sys
import tempfile


def classify(report):
    """Return 'killed' | 'survived' | 'errored' from a Vitest JSON report."""
    if not isinstance(report, dict) or "testResults" not in report:
        return "errored"
    results = report["testResults"]
    failed = [
        ar
        for tr in results
        for ar in tr.get("assertionResults", [])
        if ar.get("status") == "failed"
    ]
    for ar in failed:
        if any(str(m).lstrip().startswith("AssertionError") for m in ar.get("failureMessages", [])):
            return "killed"
    if failed or any(tr.get("status") == "failed" for tr in results) or report.get("success") is False:
        return "errored"
    return "survived"


def baseline_ok(returncode, report):
    """The unmodified suite must exit 0 with a successful, nonempty report."""
    return (
        returncode == 0
        and isinstance(report, dict)
        and report.get("success") is True
        and report.get("numTotalTests", 0) > 0
        and report.get("numFailedTests", 0) == 0
    )


def selftest():
    def t(status, msgs=None):
        return {"status": status, "title": "x", "failureMessages": msgs or []}

    cases = [
        ("assertion failure is killed", {"success": False, "testResults": [{"status": "failed", "assertionResults": [t("failed", ["AssertionError: expected 1 to be 2\n at x"])]}]}, "killed"),
        ("assertion + crash mix is killed", {"success": False, "testResults": [{"status": "failed", "assertionResults": [t("failed", ["TypeError: x"]), t("failed", ["AssertionError: y"])]}]}, "killed"),
        ("crash inside a test is errored", {"success": False, "testResults": [{"status": "failed", "assertionResults": [t("failed", ["TypeError: Cannot read properties of null"])]}]}, "errored"),
        ("import/syntax failure is errored", {"success": False, "testResults": [{"status": "failed", "message": "Transform failed", "assertionResults": []}]}, "errored"),
        ("all passing is survived", {"success": True, "testResults": [{"status": "passed", "assertionResults": [t("passed")]}]}, "survived"),
        ("missing results are errored", {}, "errored"),
        ("non-dict is errored", None, "errored"),
    ]
    base_cases = [
        ("baseline: passing nonempty suite is ok", (0, {"success": True, "numTotalTests": 5, "numFailedTests": 0}), True),
        ("baseline: nonzero exit is not ok", (1, {"success": True, "numTotalTests": 5, "numFailedTests": 0}), False),
        ("baseline: failing report is not ok", (0, {"success": False, "numTotalTests": 5, "numFailedTests": 1}), False),
        ("baseline: empty suite is not ok", (0, {"success": True, "numTotalTests": 0, "numFailedTests": 0}), False),
        ("baseline: missing report is not ok", (0, None), False),
    ]
    bad = [name for name, report, want in cases if classify(report) != want]
    bad += [name for name, args, want in base_cases if baseline_ok(*args) != want]
    for name, args, want in base_cases:
        print(f"selftest {'ok  ' if baseline_ok(*args) == want else 'FAIL'} {name}")
    for name, report, want in cases:
        print(f"selftest {'ok  ' if classify(report) == want else 'FAIL'} {name}")
    if bad:
        print("SELFTEST FAILED:", bad)
        sys.exit(1)


M = [
    # scoring
    ("scoring", "n >= 3 && sources >= 2 && direct >= 2", "sources >= 2 && direct >= 2"),
    ("scoring", "n >= 3 && sources >= 2 && direct >= 2", "n >= 3 && sources >= 2"),
    ("scoring", "n >= 3 && sources >= 2 && direct >= 2", "n >= 3 && direct >= 2"),
    ("scoring", "custom: { min: 0.05, max: 0.2 }", "custom: { min: 0.05, max: 1 }"),
    ("scoring", "customTotalMax: 0.3", "customTotalMax: 1"),
    ("scoring", "/^custom_[a-z0-9_]{1,32}$/", "/^.+$/"),
    ("scoring", "const byMax = rawNums.map((x) => x / max);", "const byMax = rawNums;"),
    ("scoring", 'if (typeof w !== "number" || !Number.isFinite(w) || w < 0)', 'if (typeof w !== "number")'),
    ("scoring", "if (cMin > cMax + EPS) return", "if (false) return"),
    ("scoring", "  assertWeightPolicy(weights);\n", ""),
    ("scoring", "if (w < BOUNDS[kind].min - EPS || w > BOUNDS[kind].max + EPS) {", "if (w > BOUNDS[kind].max + EPS) {"),
    ("scoring", "if (w < BOUNDS[kind].min - EPS || w > BOUNDS[kind].max + EPS) {", "if (w < BOUNDS[kind].min - EPS) {"),
    ("scoring", "if (customTotal > BOUNDS.customTotalMax + EPS)", "if (false)"),
    # evidence-date
    ("evidence-date", "else if (c.date.getTime() > now.getTime())", "else if (false)"),
    ("evidence-date", "c.date.getTime() > upper", "c.date.getTime() < 0"),
    ("evidence-date", "Math.min(...remaining", "Math.max(...remaining"),
    ("evidence-date", "if (excerptDates.some((d) => d === null)) return null;", "excerptDates = excerptDates.filter((d) => d !== null);"),
    ("evidence-date", 'export function validUntil(receiptDates: (Date | null)[], now: Date): Date | null {\n  assertValidDate(now, "now");', "export function validUntil(receiptDates: (Date | null)[], now: Date): Date | null {"),
    ("evidence-date", 'for (const d of excerptDates) if (d !== null) assertUsableEvidenceDate(d, now);', ""),
    # evaluation
    ("evaluation", 'return now < validUntil ? "valid" : "expired";', 'return "valid";'),
    ("evaluation", "e.candidateId === effective.candidateId &&", ""),
    ("evaluation", "Math.max(...complete.map((e) => e.requestGeneration))", "Math.min(...complete.map((e) => e.requestGeneration))"),
    ("evaluation", "if (tops.length !== 1) return null;", ""),
    ("evaluation", "if (complete.some((e) => !isGeneration(e.requestGeneration) || !isVersion(e.jobVersion))) return null;", ""),
    ("evaluation", 'assertVersion(effective.jobVersion, "job version");', ""),
    ("evaluation", '  assertVersion(started.jobVersion, "job version");\n  assertVersion(current.jobVersion, "job version");\n', ""),
    ("evaluation", 'if (current.tombstoned || started.deletionGeneration !== current.deletionGeneration) {\n    return "discard_deleted";\n  }\n', ""),
    ("evaluation", "a.modelConfig === b.modelConfig &&", "true &&"),
    ("evaluation", "a.inputSetHash === b.inputSetHash", "true"),
    ("evaluation", "started.deletionGeneration !== current.deletionGeneration", "false"),
    ("evaluation", "!current.eligibilityAllowed ||", "false ||"),
    ("evaluation", 'if (expiry === "invalid") throw new Error("invalid validUntil");', ""),
    ("evaluation", 'return expiry === "expired" ? "expired" : "publish";', 'return "publish";'),
    ("evaluation", "if (!isVersion(r.version)) {", "if (false) {"),
    # receipt-state
    ("receipt-state", "r.validation === null || !validationMatches(r, r.validation)", "false"),
    ("receipt-state", "v.claimHash === claimHash(r.claim) &&", ""),
    ("receipt-state", "v.receiptId === r.id &&", ""),
    ("receipt-state", "v.inputsHash === r.inputsHash", "true"),
    ("receipt-state", 'if (c.channel !== "ui") throw new Error("approval requires first-party UI");', ""),
    ("receipt-state", "c.receiptId !== r.id || ", ""),
    ("receipt-state", 'if (!hasExcerpts(r.excerptCount)) throw new Error("receipt cites no excerpts");', ""),
    ("receipt-state", "Number.isSafeInteger(count) && count >= 1", "Number.isSafeInteger(count) && count >= 0"),
    ("receipt-state", "Number.isSafeInteger(count) && count >= 1", "count >= 1"),
    ("receipt-state", 'if (change.excerptCount !== undefined && !hasExcerpts(change.excerptCount)) throw new Error("a receipt must cite at least one excerpt");', ""),
    ("receipt-state", '    state: "suggested",\n    validation: null,\n  };', '    state: "suggested",\n    validation: r.validation,\n  };'),
    ("receipt-state", "    claim: change.claim,\n    viewHash: change.viewHash,\n    inputsHash: change.inputsHash,\n", "    ...change,\n"),
    ("versions", "return typeof n === \"number\" && Number.isSafeInteger(n) && n >= 1;", "return typeof n === \"number\" && Number.isInteger(n) && n >= 1;"),
    ("versions", "return typeof n === \"number\" && Number.isSafeInteger(n) && n >= 0;", "return typeof n === \"number\" && Number.isInteger(n) && n >= 0;"),
    ("versions", "if (!Number.isSafeInteger(next)) throw new Error(`${label} exhausted`);", ""),
    ("versions", "assertVersion(n, label);\n  const next", "const next"),
    ("receipt-state", 'assertVersion(r.version, "receipt version");\n  requireState(r, ["suggested"], "approve");', 'requireState(r, ["suggested"], "approve");'),
    # authz
    ("authz", 'if (candidate.blockedCompanyIds.includes(company.id)) return deny("candidate_blocked_company");', ""),
    ("authz", "eligibility.candidateId !== candidate.id || ", ""),
    ("authz", "!(req.now < eligibility.nextExpiry)", "false"),
    ("authz", "ap.version === a.version &&", ""),
    ("authz", "if ((a !== undefined && !isVersion(a.version)) || (ap !== undefined && !isVersion(ap.version))) {", "if (false) {"),
    ("authz", "(ap !== undefined && !isVersion(ap.version))", "false"),
    ("authz", "g.jobId === req.job.id &&", ""),
    ("authz", "q.used >= q.limit", "q.used > q.limit"),
    ("authz", 'if (eligibility.activity !== activity) return deny("compliance_decision_wrong_activity");', ""),
    # egress
    ("egress", '  "192.88.99.0/24", // deprecated 6to4 relay\n', ""),
    ("egress", '  "168.63.129.16/32", // Azure platform services (deployment-specific)\n', ""),
    ("egress", '  "2001::/23", // IETF protocol assignments (includes benchmarking 2001:2::/48)\n', ""),
    ("egress", '  "3fff::/20", // documentation\n', ""),
    ("egress", "if (v >> 125n !== 1n) return false;", "if (false) return false;"),
    ("egress", "if (v >> 32n === V6_MAPPED_PREFIX) {", "if (false) {"),
    ("egress", '.replace(/\\.$/, "")', ""),
    ("egress", "if (new Set(hashes).size > 1) return", "if (false) return"),
    # eligibility conflict detection: each compared field on its own
    ("eligibility", "    a.version === b.version &&\n", ""),
    ("eligibility", "    a.satisfied === b.satisfied &&\n", ""),
    ("eligibility", "    a.effectiveFrom.getTime() === b.effectiveFrom.getTime() &&\n", ""),
    ("eligibility", "a.effectiveFrom.getTime() === b.effectiveFrom.getTime() &&\n    (a.expiresAt?.getTime() ?? null) === (b.expiresAt?.getTime() ?? null)", "a.effectiveFrom.getTime() === b.effectiveFrom.getTime()"),
    # recency boundaries, one at a time
    ("evidence-date", "for (const months of [6, 12, 24])", "for (const months of [6, 24])"),
    ("evidence-date", "for (const months of [6, 12, 24])", "for (const months of [6, 12])"),
    ("evidence-date", "for (const months of [6, 12, 24])", "for (const months of [6])"),
    # receipt state guards: widen each allowed set by one state
    ("receipt-state", 'requireState(r, ["suggested"], "approve")', 'requireState(r, ["suggested", "approved"], "approve")'),
    ("receipt-state", 'requireState(r, ["suggested"], "approve")', 'requireState(r, ["suggested", "withdrawn"], "approve")'),
    ("receipt-state", 'requireState(r, ["suggested"], "approve")', 'requireState(r, ["suggested", "invalidated"], "approve")'),
    ("receipt-state", 'requireState(r, ["suggested"], "approve")', 'requireState(r, ["suggested", "rejected"], "approve")'),
    ("receipt-state", 'requireState(r, ["suggested"], "reject")', 'requireState(r, ["suggested", "approved"], "reject")'),
    ("receipt-state", 'requireState(r, ["approved"], "withdraw")', 'requireState(r, ["approved", "suggested"], "withdraw")'),
    ("receipt-state", 'requireState(r, ["suggested", "approved"], "invalidate")', 'requireState(r, ["suggested", "approved", "withdrawn"], "invalidate")'),
    ("receipt-state", 'requireState(r, ["suggested", "approved"], "invalidate")', 'requireState(r, ["approved"], "invalidate")'),
    ("receipt-state", 'requireState(r, ["suggested"], "validate")', 'requireState(r, ["suggested", "approved"], "validate")'),
    # multi-location triggers, input-set identity, weighted aggregation
    ("eligibility", "req.triggeredBy.some((t) => touchedVia.has(t))", "req.triggeredBy.every((t) => touchedVia.has(t))"),
    ("evaluation", "return `${r.id}@${r.version}`;", "return `x@${r.version}`;"),
    ("scoring", "acc += weights[id]! * s;", "acc += s / ids.length;"),
    ("scoring", "acc += weights[id]! * s;", "acc += weights[id]! * Math.max(2, s);"),
    # exact band transitions and the earliest-publication bound
    ("evidence-date", "now < addMonthsUTC(date, 6)", "now <= addMonthsUTC(date, 6)"),
    ("evidence-date", "now < addMonthsUTC(date, 12)", "now <= addMonthsUTC(date, 12)"),
    ("evidence-date", "now < addMonthsUTC(date, 24)", "now <= addMonthsUTC(date, 24)"),
    ("evidence-date", "Math.min(...pubTimes)", "Math.max(...pubTimes)"),
    ("evidence-date", 'c.kind !== "publication" && upper !== undefined', 'c.kind === "self_reported" && upper !== undefined'),
    ("evidence-date", 'c.kind !== "publication" && upper !== undefined', 'c.kind === "source_work" && upper !== undefined'),
    # URL protections, each on its own
    ("egress", "if (u.username || u.password)", "if (u.username)"),
    ("egress", "if (u.username || u.password)", "if (u.password)"),
    ("egress", "for (const h of [pathHash, ...queryHashes])", "for (const h of [...queryHashes])"),
    ("egress", "for (const h of [pathHash, ...queryHashes])", "for (const h of [pathHash])"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(localhost|internal|localdomain|home|lan)"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(localhost|local|internal|home|lan)"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(localhost|local|internal|localdomain|lan)"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(localhost|local|internal|localdomain|home)"),
    ("egress", "(localhost|local|internal|localdomain|home|lan)", "(local|internal|localdomain|home|lan)"),
    # a denial must really deny; normalization must not distort valid weights
    ("eligibility", "allowed: false,\n    reasons: [...new Set(reasons)]", "allowed: true,\n    reasons: [...new Set(reasons)]"),
    ("eligibility", "return { ...base, allowed: true, reasons: [], rulesVersion, nextExpiry };", "return { ...base, allowed: false, reasons: [], rulesVersion, nextExpiry };"),
    ("scoring", "const scaled = byMax.map((x) => x / total);", "const scaled = byMax.map((x) => (x * x) / sum(byMax.map((y) => y * y)));"),
    # time of day, publication equality, identifier character sets
    ("evidence-date", "const r = new Date(date.getTime());", "const r = new Date(date.getTime()); r.setUTCHours(0, 0, 0, 0);"),
    ("evidence-date", "const r = new Date(date.getTime());", "const r = new Date(date.getTime()); r.setUTCMilliseconds(0);"),
    ("evidence-date", "c.date.getTime() > upper", "c.date.getTime() >= upper"),
    ("egress", "const YT_ID = /^[A-Za-z0-9_-]{11}$/;", "const YT_ID = /^.{11}$/;"),
    ("egress", "!/^\\d+$/.test(id)", "!/^\\d+/.test(id)"),
    # custom-cap redistribution, 30% custom total, evaluation scoping, fingerprints, boundary equalities
    ("scoring", "customIdx.forEach((i, k) => (w[i] = cw[k]!));", "customIdx.forEach((i, k) => (w[i] = cw[cw.length - 1 - k]!));"),
    ("scoring", "coreIdx.forEach((i, k) => (w[i] = kw[k]!));", "coreIdx.forEach((i, k) => (w[i] = kw[kw.length - 1 - k]!));"),
    ("scoring", "customTotalMax: 0.3", "customTotalMax: 0.2"),
    ("evaluation", "e.jobId === effective.jobId &&\n      ", ""),
    ("evaluation", "e.jobVersion === effective.jobVersion,", "true,"),
    ("eligibility", "applied.push([key, rules.version]);", "applied.push([\"\", rules.version]);"),
    ("eligibility", "applied.push([key, rules.version]);", "if (key !== \"US\") applied.push([key, rules.version]);"),
    ("eligibility", "ev.revision < 0", "ev.revision <= 0"),
    ("evidence-date", "c.date.getTime() > now.getTime()", "c.date.getTime() >= now.getTime()"),
    ("authz", 'if (actor.role === "viewer")', 'if (actor.role !== "recruiter")'),
    ("egress", '(segs[0] === "video" ? segs.slice(1) : [])', "segs.slice(1)"),
    ("egress", 'new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"])', 'new Set(["vimeo.com", "player.vimeo.com"])'),
    ("egress", "const YT_ID = /^[A-Za-z0-9_-]{11}$/;", "const YT_ID = /^[A-Za-z0-9]{11}$/;"),
    ("egress", "let s = input.toLowerCase();", "let s = input;"),
    # public entry point
    ("index", 'export * from "./versions";\n', ""),
    # eligibility
    ("eligibility", 'new Map([["US", new Set<LocationLabel>(ALL_LABELS)]])', "new Map()"),
    ("eligibility", "ev.expiresAt <= input.now", "ev.expiresAt < input.now"),
    ("eligibility", "if (ev.version !== req.version)", "if (false)"),
    ("eligibility", "ev.effectiveFrom > input.now", "false"),
    ("eligibility", "return ev.candidateId === input.candidateId && ev.jobId === input.jobId;", "return ev.jobId === input.jobId;"),
    ("eligibility", "return ev.candidateId === input.candidateId && ev.jobId === input.jobId;", "return ev.candidateId === input.candidateId;"),
    ("eligibility", "return ev.candidateId === null && ev.jobId === null;", "return ev.candidateId === null;"),
    ("eligibility", "return ev.candidateId === null && ev.jobId === null;", "return ev.jobId === null;"),
    ("eligibility", "return ev.candidateId === input.candidateId && ev.jobId === null;", "return ev.candidateId === input.candidateId;"),
    ("eligibility", "return ev.candidateId === input.candidateId && ev.jobId === null;", "return ev.jobId === null;"),
    ("eligibility", "return ev.jobId === input.jobId && ev.candidateId === null;", "return ev.jobId === input.jobId;"),
    ("eligibility", "return ev.jobId === input.jobId && ev.candidateId === null;", "return ev.candidateId === null;"),
    ("eligibility", "Math.min(...expiries.map", "Math.max(...expiries.map"),
    ("eligibility", "const top = Math.max(...matching.map((ev) => ev.revision));", "const top = Math.min(...matching.map((ev) => ev.revision));"),
    ("eligibility", "if (authoritative.some((ev) => !sameRecord(ev, authoritative[0]!))) {", "if (false) {"),
    ("eligibility", "if (!has(applic.reviewedStates, p.state)) {", "if (false) {"),
    ("eligibility", "if (known.length > 0) reasons.push", "if (false) reasons.push"),
    ("eligibility", "if (req.triggeredBy && !req.triggeredBy.some((t) => touchedVia.has(t))) continue;", ""),
    ("eligibility", "if (req.activities && !req.activities.includes(input.activity)) continue;", ""),
    ("eligibility", "if (matching.some((ev) => !Number.isSafeInteger(ev.revision) || ev.revision < 0)) {", "if (false) {"),
    ("eligibility", "if (matching.some((ev) => !validDate(ev.effectiveFrom)", "if (false && matching.some((ev) => !validDate(ev.effectiveFrom)"),
    # evidence set: cap, sufficiency, source groups, highlights (spec 4b)
    ("evidence-set", "export const MAX_APPROVED_RECEIPTS = 12;", "export const MAX_APPROVED_RECEIPTS = 13;"),
    ("evidence-set", "if (distinct.size !== approvedIds.length) return", "if (false) return"),
    ("evidence-set", 'if (distinct.size > MAX_APPROVED_RECEIPTS) return { ok: false, reason: "cap_reached" };\n', ""),
    ("evidence-set", "if (distinct.has(receiptId)) return { ok: true };", ""),
    ("evidence-set", "return distinct.size < MAX_APPROVED_RECEIPTS ? { ok: true }", "return distinct.size <= MAX_APPROVED_RECEIPTS ? { ok: true }"),
    ("evidence-set", "!Number.isInteger(min) || ", ""),
    ("evidence-set", "min < MIN_RECEIPTS_BOUNDS.min || ", ""),
    ("evidence-set", " || min > MIN_RECEIPTS_BOUNDS.max", ""),
    ("evidence-set", "if (!Number.isSafeInteger(usableReceipts) || usableReceipts < 0) {", "if (usableReceipts < 0) {"),
    ("evidence-set", "if (!Number.isSafeInteger(usableReceipts) || usableReceipts < 0) {", "if (!Number.isSafeInteger(usableReceipts)) {"),
    ("evidence-set", 'return usableReceipts >= minReceipts ? "enough"', 'return usableReceipts > minReceipts ? "enough"'),
    ("evidence-set", "  assertMinReceipts(minReceipts);\n  const enough: T[] = [];", "  const enough: T[] = [];"),
    ("evidence-set", "const list = bySource.get(item.sourceId);", "const list = bySource.get(item.sourceId + item.sourceId);"),
    ("evidence-set", "if (seen.has(item.receiptId)) throw", "if (false) throw"),
    ("evidence-set", "Number.isNaN(item.evidenceDate.getTime())", "false"),
    ("evidence-set", "if (times.length >= 2)", "if (times.length >= 1)"),
    ("evidence-set", "if (times.length >= 2)", "if (times.length > 2)"),
    ("evidence-set", "Math.max(...times)", "Math.min(...times)"),
    ("evidence-set", "if (item.setsScoreFor.length > 0)", "if (false)"),
    ("evidence-set", "if (item.weakensScoreFor.length > 0)", "if (false)"),
    ("evidence-set", "item.evidenceDate.getTime() === newest", "item.evidenceDate.getTime() <= newest"),
    ("evidence-set", 'const REASON_ORDER: readonly HighlightReason[] = ["set_score", "weakens_score", "newest"];', 'const REASON_ORDER: readonly HighlightReason[] = ["newest", "weakens_score", "set_score"];'),
    ("evidence-set", "if (reasons.size > 0) out.set", "out.set"),
    ("evidence-set", "for (const group of groupBySource(items)) {", 'for (const group of [{ sourceId: "all", items: [...items] }]) {'),
    # summary vetting
    ("evidence-summary", 'else if (!Array.isArray(line.citations) || line.citations.length === 0) drop(line, "no_citation");', 'else if (false) drop(line, "no_citation");'),
    ("evidence-summary", "line.citations.some((id) => !approved.has(id))", "line.citations.every((id) => !approved.has(id))"),
    ("evidence-summary", "else if (hidden.some((re) => re.test(text)))", "else if (false)"),
    ("evidence-summary", "else if (RECOMMENDATION.some((re) => re.test(text)))", "else if (false)"),
    ("evidence-summary", "else if (PROTECTED.some((re) => re.test(text)))", "else if (false)"),
    ("evidence-summary", '.replace(INVISIBLE, "")', ""),
    ("evidence-summary", '.normalize("NFKD")', ""),
    ("evidence-summary", ".toLowerCase()", ""),
    ("evidence-summary", r"(?<![\\p{L}\\p{N}])${escapeRegExp(n)}", "${escapeRegExp(n)}"),
    ("evidence-summary", r"${escapeRegExp(n)}(?![\\p{L}\\p{N}])", "${escapeRegExp(n)}"),
    ("evidence-summary", r'return s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");', "return s;"),
    ("evidence-summary", 'if (n === "") throw new Error("hidden terms must be non-empty strings");', ""),
    ("evidence-summary", 'if (text === "") drop(line, "empty");', 'if (false) drop(line, "empty");'),
    ("evidence-summary", r"  /\brecommend(?:s|ed|ing|ation|ations)?\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:hire|hires|hired|hiring)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\breject(?:s|ed|ing|ion|ions)?\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:un)?qualified\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:best|top|strong|weak|ideal|perfect|poor|good|bad|great)\s+(?:candidate|fit|match|hire|applicant)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\bworth\s+(?:your|the|a)\s+time\b/u," + "\n", ""),
    ("evidence-summary", r"  /\bshort-?list(?:s|ed|ing)?\b/u," + "\n", ""),
    ("evidence-summary", r"  /\bshould\s+(?:be\s+)?(?:contact|contacted|interview|interviewed|hire|hired|advance|advanced|pass|passed)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:gender|sex|sexual|orientation|transgender|male|female|woman|women)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:race|racial|ethnic|ethnicity|nationality|citizenship|immigrant|immigration)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\bnational origin\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:religion|religious|disabled|disability|pregnant|pregnancy|married|marital|veteran)\b/u," + "\n", ""),
    ("evidence-summary", r"  /\b(?:age|aged|young|younger|youth|elderly)\b/u," + "\n", ""),
    # invisible-character stripping, one character at a time; counter-evidence coverage
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/u;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\u00ad\u200b-\u200f\u2060\ufeff]/gu;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\u200b-\u200f]/gu;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\u2060-\u2064]/gu;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\ufe00-\ufe0f]/gu;"),
    ("evidence-summary", r"const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;", r"const INVISIBLE = /[\u00ad\u034f]/gu;"),
    ("evidence-summary", "if (!approved.has(id)) throw new Error(`counter-evidence receipt ${id} is not approved`);", ""),
    ("evidence-summary", 'result.kept.filter((l) => l.section === "does_not_show")', 'lines.filter((l) => l.section === "does_not_show")'),
    ("evidence-summary", 'result.kept.filter((l) => l.section === "does_not_show")', "result.kept"),
    ("evidence-summary", 'else if (line.section !== "shows" && line.section !== "does_not_show") drop(line, "invalid_section");', ""),
    ("evidence-summary", "required.filter((id) => !covered.has(id))", "[]"),
    ("evidence-summary", "[...new Set(ctx.counterEvidenceReceiptIds ?? [])]", "[...(ctx.counterEvidenceReceiptIds ?? [])]"),
    ("evidence-summary", "result.complete = result.uncoveredCounterEvidence.length === 0;", "result.complete = true;"),
    # neutral order: no scores, deterministic, depends on the seed and every id
    ("evidence-set", 'if (typeof seed !== "string" || seed === "") throw new Error("a session seed is required");', ""),
    ("evidence-set", 'if (new Set(candidateIds).size !== candidateIds.length) throw new Error("duplicate candidate ids");', ""),
    ("evidence-set", 'sha256Hex(JSON.stringify([seed, id]))', 'sha256Hex(JSON.stringify([id]))'),
    ("evidence-set", 'sha256Hex(JSON.stringify([seed, id]))', 'sha256Hex(JSON.stringify([seed]))'),
    ("evidence-set", 'sha256Hex(JSON.stringify([seed, id]))', "String(Math.random())"),
    # the shared hash: a wrong digest must fail the equivalence test
    ("sha256", "return bytesToHex(sha256(utf8ToBytes(text)));", 'return bytesToHex(sha256(utf8ToBytes(text))).toUpperCase();'),
    ("sha256", "return bytesToHex(sha256(utf8ToBytes(text)));", 'return bytesToHex(sha256(utf8ToBytes(text))).slice(0, 63);'),
    ("receipt-state", "sha256Hex(JSON.stringify(claim))", "sha256Hex(claim)"),
    ("evaluation", "sha256Hex(lines.join(\"\\n\"))", "sha256Hex(lines.join(\"\"))"),
    ("evidence-set", "    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))\n", "    .sort((a, b) => (a.id < b.id ? -1 : 1))\n"),
    # public entry point
    ("index", 'export * from "./evidence-set";\n', ""),
    ("index", 'export * from "./evidence-summary";\n', ""),
    # C4: consent, rights, profile, company name keys, notifications, requests
    ("consent", "if (!record || record.version !== currentVersion) return false;", "if (!record) return false;"),
    ("consent", "return CONSENT_POINTS.every((point) => record.points[point] === true);", "return CONSENT_POINTS.some((point) => record.points[point] === true);"),
    ("consent", 'return consentInForce(state.consent) && typeof state.rightsAttestedAt === "number";', "return consentInForce(state.consent);"),
    ("consent", 'return consentInForce(state.consent) && typeof state.rightsAttestedAt === "number";', 'return typeof state.rightsAttestedAt === "number";'),
    ("consent", 'return value.normalize("NFKC").replace(/\\p{Default_Ignorable_Code_Point}/gu, "").trim();', 'return value.replace(/\\p{Default_Ignorable_Code_Point}/gu, "").trim();'),
    ("consent", 'return value.normalize("NFKC").replace(/\\p{Default_Ignorable_Code_Point}/gu, "").trim();', 'return value.normalize("NFKC").trim();'),
    ("consent", 'return value.normalize("NFKC").replace(/\\p{Default_Ignorable_Code_Point}/gu, "").trim();', 'return value.normalize("NFKC").replace(/\\p{Default_Ignorable_Code_Point}/gu, "");'),
    ("consent", 'return visibleText(name).replace(/\\s+/gu, " ").toLowerCase();', 'return visibleText(name).toLowerCase();'),
    ("consent", 'return visibleText(name).replace(/\\s+/gu, " ").toLowerCase();', 'return visibleText(name).replace(/\\s+/gu, " ");'),
    ("consent", 'return key.length === 0 || Array.from(visibleText(name)).length > MAX_COMPANY_NAME_LENGTH ? "invalid_company_name" : null;', 'return Array.from(visibleText(name)).length > MAX_COMPANY_NAME_LENGTH ? "invalid_company_name" : null;'),
    ("consent", 'return key.length === 0 || Array.from(visibleText(name)).length > MAX_COMPANY_NAME_LENGTH ? "invalid_company_name" : null;', 'return key.length === 0 || visibleText(name).length > MAX_COMPANY_NAME_LENGTH ? "invalid_company_name" : null;'),
    ("consent", 'return key.length === 0 || Array.from(visibleText(name)).length > MAX_COMPANY_NAME_LENGTH ? "invalid_company_name" : null;', 'return key.length === 0 ? "invalid_company_name" : null;'),
    ("consent", "const name = visibleText(input.name);", "const name = input.name.trim();"),
    ("consent", "if (name.length === 0 || codePoints(name) > MAX_NAME_LENGTH) return \"invalid_name\";", "if (name.length === 0) return \"invalid_name\";"),
    ("consent", 'if (!LINKEDIN_PROFILE.test(input.linkedinUrl.trim())) return "invalid_linkedin";', ""),
    ("consent", "/^https:\\/\\/(?:www\\.)?linkedin\\.com\\/in\\/[^\\s/?#]+\\/?$/", "/linkedin\\.com\\/in\\//"),
    ("consent", 'if (codePoints(input.bio.trim()) > MAX_BIO_LENGTH) return "invalid_bio";', ""),
    ("account", "policy: channels(true, false),", "policy: channels(true, true),"),
    ("account", "updates: channels(true, true),", "updates: channels(false, true),"),
    ("account", "const channels = (app: boolean, email: boolean): NotificationChannels => Object.freeze({ app, email });", "const channels = (app: boolean, email: boolean): NotificationChannels => ({ app, email });"),
    ("account", "const length = Array.from(visibleText(detail)).length;", "const length = detail.length;"),
    ("account", 'if (length < MIN_REQUEST_DETAIL) return "detail_too_short";', ""),
    ("account", 'if (length > MAX_REQUEST_DETAIL) return "detail_too_long";', ""),
    ("account", "export const MAX_OPEN_REQUESTS = 50;", "export const MAX_OPEN_REQUESTS = 51;"),
    ("consent", "export const MAX_NAME_BLOCKS = 200;", "export const MAX_NAME_BLOCKS = 201;"),
    ("index", 'export * from "./consent";\n', ""),
    ("index", 'export * from "./account";\n', ""),
]

CONVEX_ROOT = pathlib.Path(__file__).resolve().parents[3]
CONVEX_CMD = ["npx", "vitest", "run", "--config", "convex/vitest.config.mts"]

# Convex authorization adapter: (file relative to the repo root, protection, weakened version).
# Each weakening must make a real test assertion fail. Crash-only weakenings are not used (they prove nothing).
MC = [
    ('convex/candidate/propose.ts', 'if (support !== "supported") return outcome(support);', 'if (false) return outcome(support);'),
    # T1 review fixes: receipt edits, empty excerpt sets, check outcomes, masking
    ("convex/candidate/receiptLimits.ts", 'const trimmed = claim.trim();', 'const trimmed = claim;'),
    ("convex/candidate/receiptLimits.ts", 'visibleClaim(trimmed).length === 0 || ', ''),
    ("convex/candidate/receiptLimits.ts", 'visibleClaim(trimmed).length === 0', 'trimmed.length === 0'),
    ("convex/candidate/receiptLimits.ts", '.replace(/\\p{Default_Ignorable_Code_Point}/gu, "").trim();', '.trim();'),
    ("convex/candidate/receiptLimits.ts", '.replace(/\\p{Default_Ignorable_Code_Point}/gu, "").trim();', '.replace(/\\p{Default_Ignorable_Code_Point}/gu, "");'),
    ("convex/candidate/receiptLimits.ts", ' || claimLength(trimmed) > MAX_CLAIM_LENGTH', ''),
    ("convex/candidate/receiptLimits.ts", 'return Array.from(claim).length;', 'return claim.length;'),
    ("convex/candidate/receiptLimits.ts", 'excerptIds.length < 1 || ', ''),
    ("convex/candidate/receiptLimits.ts", 'excerptIds.length > MAX_EXCERPTS_PER_RECEIPT || ', ''),
    ("convex/candidate/receiptLimits.ts", ' || new Set(excerptIds).size !== excerptIds.length', ''),
    ("convex/candidate/receipts.ts", 'const claim = checkReceiptEdit(requested, excerptIds);', 'const claim = requested;'),
    ("convex/candidate/receipts.ts", 'excerptCount: row.excerptIds.length', 'excerptCount: 1'),
    ("convex/candidate/receipts.ts", 'const check = row.check?.version === row.version ? row.check : undefined;', 'const check = row.check;'),
    ("convex/candidate/receipts.ts", 'if (row.state !== "suggested" || validatedNow(row) ||', 'if (validatedNow(row) ||'),
    ("convex/candidate/receipts.ts", '|| validatedNow(row) || row.excerptIds.length === 0', '|| row.excerptIds.length === 0'),
    ("convex/candidate/receipts.ts", '|| row.excerptIds.length === 0 || check?.status', '|| check?.status'),
    ("convex/candidate/receipts.ts", ' || check?.status === "unsupported") throw', ') throw'),
    ("convex/candidate/receipts.ts", 'if (now - (check?.at ?? row.updatedAt) < CHECK_AGAIN_COOLDOWN_MS) throw new ConvexError("check_too_soon");', ''),
    ("convex/candidate/receipts.ts", 'await ctx.scheduler.runAfter(0, internal.candidate.propose.validateReceipt, { receiptId });\n    return null;', 'return null;'),
    ("convex/candidate/validation.ts", 'if (row.excerptIds.length < 1 || row.excerptIds.length > MAX_EXCERPTS_PER_RECEIPT) return null;', ''),
    ("convex/candidate/validation.ts", 'if (row.excerptIds.length < 1) throw new ConvexError("no_excerpts");', ''),
    ("convex/candidate/validation.ts", 'check: undefined, updatedAt: Date.now() });\n    return null;', 'updatedAt: Date.now() });\n    return null;'),
    ("convex/candidate/validation.ts", 'row.version !== version || row.validation !== null', 'row.validation !== null'),
    ("convex/candidate/validation.ts", ' || row.validation !== null) return false;', ') return false;'),
    ("convex/candidate/modelClients.ts", 'supportRequest({ excerpt: maskLinksAndEmails(excerpt),', 'supportRequest({ excerpt,'),
    ("convex/candidate/modelClients.ts", 'claim: maskLinksAndEmails(claim) }', 'claim }'),
    ("convex/candidate/modelClients.ts", 'return "masking_refused";', 'return "unsupported";'),
    ("convex/candidate/modelClients.ts", '  } catch {\n    return "unavailable";\n  }\n}', '  } catch {\n    return "unsupported";\n  }\n}'),
    ("convex/candidate/judgmentText.ts", '.replace(EMAIL, "[email omitted]")', ''),
    ('convex/candidate/proposeLogic.ts', '|| new Set(item.excerptIds).size !== item.excerptIds.length', '|| false'),
    ('convex/candidate/proposeLogic.ts', 'remaining -= bounded.length;', 'remaining -= 0;'),
    ('convex/candidate/proposeLogic.ts', '.slice(0, bounded.length).join("")', '.join("")'),
    ('convex/candidate/proposeLogic.ts', '!exactKeys(item, ["claim", "excerptIds"]) ||', 'false ||'),
    ('convex/candidate/proposeLogic.ts', 'item.excerptIds.some((id) => typeof id !== "string" || !allowedIds.has(id))', 'false'),
    ('convex/candidate/proposeLogic.ts', 'parsed.proposals.length > MAX_PROPOSALS', 'false'),
    ('convex/candidate/proposeLogic.ts', 'Array.from(maskLinksAndEmails(bounded.join("")))', 'Array.from(bounded.join(""))'),
    ('convex/candidate/validation.ts', 'e.candidateId === row.candidateId && e.sourceId === row.sourceId);\n    if (excerpts.length !== row.excerptIds.length) return null;', 'e.candidateId === row.candidateId);\n    if (excerpts.length !== row.excerptIds.length) return null;'),
    ('convex/candidate/validation.ts', 'source.candidateId !== candidateId || source.status !== "ingested"', 'false'),
    ('convex/candidate/validation.ts', 'source.status !== "ingested"', 'false'),
    ('convex/candidate/validation.ts', 'r.state === "suggested").length', 'r.state === "approved").length'),
    ('convex/candidate/validation.ts', 'open >= MAX_OPEN_SUGGESTIONS_PER_SOURCE', 'false'),
    ('convex/candidate/validation.ts', 'visibleClaim(claim).length > 0 && ', ''),
    ('convex/candidate/validation.ts', 'visibleClaim(claim).length > 0', 'claim.length > 0'),
    ('convex/candidate/validation.ts', 'claimLength(claim) <= MAX_CLAIM_LENGTH', 'true'),
    ('convex/candidate/validation.ts', 'claimLength(claim) <= MAX_CLAIM_LENGTH', 'claim.length <= MAX_CLAIM_LENGTH'),
    ('convex/candidate/validation.ts', 'ids.length > 0 && ids.length <= MAX_EXCERPTS_PER_RECEIPT', 'ids.length > 0'),
    ('convex/candidate/validation.ts', 'ids.length <= MAX_EXCERPTS_PER_RECEIPT', 'true'),
    ('convex/candidate/validation.ts', 'e.candidateId === candidateId && e.sourceId === sourceId', 'true'),
    ('convex/candidate/validation.ts', 'e.candidateId === candidateId && e.sourceId === sourceId', 'e.candidateId === candidateId'),
    ('convex/candidate/validation.ts', 'excerpts.length === ids.length;', 'true;'),
    ('convex/candidate/validation.ts', 'if (seen.has(key))', 'if (false)'),
    ('convex/candidate/validation.ts', 'const ids = [...new Set(item.excerptIds)];', 'const ids = item.excerptIds;'),
    ('convex/candidate/validation.ts', 'const claim = item.claim.trim();', 'const claim = item.claim;'),
    ('convex/candidate/validation.ts', 'validation: null, createdAt: now', 'validation: { receiptId: "x", receiptVersion: 1, claimHash: "x", inputsHash: "x" }, createdAt: now'),
    ('convex/candidate/validation.ts', 'if (!row || row.state !== "suggested") return null;', 'if (!row) return null;'),
    ('convex/candidate/validation.ts', 'if (excerpts.length !== row.excerptIds.length) return null;', 'if (false) return null;'),
    ('convex/candidate/validation.ts', 'if (!row || row.state !== "suggested") throw new ConvexError("not_found");', 'if (!row) throw new ConvexError("not_found");'),
    ('convex/candidate/validation.ts', 'row.version !== args.version ||', 'false ||'),
    ('convex/candidate/validation.ts', 'claimHash(row.claim) !== args.claimHash ||', 'false ||'),
    ('convex/candidate/validation.ts', 'row.inputsHash !== args.inputsHash) throw', 'false) throw'),
    ('convex/candidate/validation.ts', '(await inputsHashFor(excerpts)) !== row.inputsHash', 'false'),
    # authorize: session and platform-role gates
    ("convex/authz/index.ts", 'return actor.role === "candidate" ? allow(request, actor, { candidateId: actor.userId }) : deny("wrong_role");', "return allow(request, actor, { candidateId: actor.userId });"),
    ("convex/authz/index.ts", 'if (actor.role !== "operator") return deny("wrong_role");', ""),
    ("convex/authz/index.ts", 'if (actor.role !== "recruiter") return deny("wrong_role");', ""),
    # membership and company gates
    ("convex/authz/index.ts", 'if (membership.status !== "active") return { deny: "membership_removed" };', ''),
    ("convex/authz/index.ts", 'if (membership.role === "viewer") return { deny: "role_cannot_review" };', ''),
    ("convex/authz/index.ts", 'company.status !== "approved"', 'company.status === "rejected"'),
    ("convex/authz/index.ts", 'if (!company.domainVerified) return "company_domain_unverified";', ''),
    ("convex/authz/index.ts", 'if (job.status !== "published" && !(alsoClosed && job.status === "closed")) return "job_not_open";', 'if (job.status === "draft") return "job_not_open";'),
    ("convex/authz/index.ts", 'if (job.status !== "published" && !(alsoClosed && job.status === "closed")) return "job_not_open";', 'if (job.status === "closed") return "job_not_open";'),
    ("convex/authz/index.ts", '.withIndex("by_company_user", (q) => q.eq("companyId", companyId).eq("userId", userId))', '.withIndex("by_company_user", (q) => q.eq("companyId", companyId))'),
    # candidate gate
    ("convex/authz/index.ts", 'if (!candidate || candidate.role !== "candidate") return "candidate_not_found";', 'if (!candidate) return "candidate_not_found";'),
    ("convex/authz/index.ts", 'if (settings?.deleted) return "candidate_deleted";', ""),
    ("convex/authz/index.ts", "if (!settings || !settings.visible)", "if (settings && !settings.visible)"),
    ("convex/authz/index.ts", 'if (block) return "candidate_blocks_company";', ""),
    ("convex/authz/index.ts", '.eq("candidateId", scope.candidateId).eq("companyId", scope.companyId))', '.eq("candidateId", scope.candidateId))'),
    ("convex/authz/index.ts", 'if (!eligibility || eligibility.outcome !== "allow")', 'if (eligibility && eligibility.outcome !== "allow")'),
    ("convex/authz/index.ts", 'eligibility.outcome !== "allow"', 'eligibility.outcome === "deny"'),
    ("convex/authz/index.ts", '.withIndex("by_pair", (q) => q.eq("candidateId", scope.candidateId).eq("jobId", scope.jobId))', '.withIndex("by_pair", (q) => q.eq("candidateId", scope.candidateId))'),
    ("convex/authz/index.ts", "const gate = await candidateGate(ctx, { companyId, jobId: request.jobId, candidateId: request.candidateId });\n      if (gate) return deny(gate);", ""),
    # (Z1) who reviews and who sees shares: Admins and Recruiters review; hiring managers are job-scoped and see shares only
    ("convex/authz/index.ts", 'const canReview = (role: CompanyRole) => role === "admin" || role === "recruiter";', 'const canReview = (role: CompanyRole) => role === "admin" || role === "recruiter" || role === "hiring_manager";'),
    ("convex/authz/index.ts", 'if (reviewOnly && via !== "review") return deny("role_cannot_review");', ''),
    ("convex/authz/index.ts", 'if (request.op === "employer.sharedCandidate" && via !== "share") return deny("role_cannot_review");', ''),
    ("convex/authz/index.ts", 'if (via === "share" && !(await assignedToJob(ctx, request.jobId, actor.userId))) return deny("not_assigned_to_job");', ''),
    ("convex/authz/index.ts", 'return rows.some((row) => row.status === "active");', 'return rows.length > 0;'),
    ("convex/authz/index.ts", '.withIndex("by_job_user", (q) => q.eq("jobId", jobId).eq("userId", userId))', '.withIndex("by_job_user", (q) => q.eq("jobId", jobId))'),
    ("convex/authz/index.ts", 'if (via === "share" && !(await activeShare(', 'if (false && !(await activeShare('),
    ("convex/authz/index.ts", 'if (row.status !== "active" || row.companyId !== scope.companyId) continue;', 'if (row.companyId !== scope.companyId) continue;'),
    ("convex/authz/index.ts", 'if (row.status !== "active" || row.companyId !== scope.companyId) continue;', 'if (row.status !== "active") continue;'),
    ("convex/authz/index.ts", 'if (!("deny" in sharer) && canReview(sharer.role)) return true;', 'return true;'),
    ("convex/authz/index.ts", 'if (!("deny" in sharer) && canReview(sharer.role)) return true;', 'if (!("deny" in sharer)) return true;'),
    ("convex/authz/index.ts", '.eq("hiringManagerId", scope.managerId).eq("jobId", scope.jobId).eq("candidateId", scope.candidateId))', '.eq("hiringManagerId", scope.managerId).eq("jobId", scope.jobId))'),
    # reveal grants (identity)
    ("convex/authz/index.ts", 'grants.some((grant) => grant.status === "active")', 'grants.length > 0'),
    ("convex/authz/index.ts", '.eq("jobId", request.jobId).eq("candidateId", request.candidateId),', '.eq("jobId", request.jobId),'),
    # (Z1) share targets
    ("convex/authz/index.ts", 'if ("deny" in target || target.role !== "hiring_manager") return deny("share_target_invalid");', 'if ("deny" in target) return deny("share_target_invalid");'),
    ("convex/authz/index.ts", 'if ("deny" in target || target.role !== "hiring_manager") return deny("share_target_invalid");', ''),
    ("convex/authz/index.ts", 'if (!(await assignedToJob(ctx, request.jobId, request.hiringManagerId))) return deny("share_target_invalid");', ''),
    # (Z1) interview feedback: round of the job, an active grant on the job, assignment
    ("convex/authz/index.ts", 'if (!round || round.jobId !== request.jobId || round.companyId !== companyId) return deny("round_not_found");', 'if (!round) return deny("round_not_found");'),
    ("convex/authz/index.ts", 'if (!(await activeGrantOnJob(ctx, companyId, request.jobId, request.candidateId))) return deny("no_active_grant");', ''),
    ("convex/authz/index.ts", '.eq("jobId", jobId).eq("candidateId", candidateId).eq("status", "active"))', '.eq("jobId", jobId).eq("candidateId", candidateId))'),
    ("convex/authz/index.ts", '.eq("jobId", jobId).eq("candidateId", candidateId).eq("status", "active"))', '.eq("jobId", jobId))'),
    ("convex/authz/index.ts", 'const mustBeAssigned = request.access === "give" || via === "share";', 'const mustBeAssigned = request.access === "give";'),
    ("convex/authz/index.ts", 'const mustBeAssigned = request.access === "give" || via === "share";', 'const mustBeAssigned = via === "share";'),
    ("convex/authz/index.ts", 'if (mustBeAssigned && !round.interviewerIds.includes(actor.userId))', 'if (false)'),
    # (Z1) employer metadata and counts
    ("convex/authz/index.ts", 'if (actor.role !== "recruiter") return deny("wrong_role");\n      const companyId = request.companyId;', 'const companyId = request.companyId;'),
    ("convex/authz/index.ts", 'if (actor.role !== "recruiter") return deny("wrong_role");\n      const job = await ctx.db.get(request.jobId);\n      if (!job) return deny("job_not_found");\n      const companyId = job.companyId;\n      const membership = await activeMembership(ctx, companyId, actor.userId);\n      if ("deny" in membership) return deny(membership.deny);\n      const role', 'const job = await ctx.db.get(request.jobId);\n      if (!job) return deny("job_not_found");\n      const companyId = job.companyId;\n      const membership = await activeMembership(ctx, companyId, actor.userId);\n      if ("deny" in membership) return deny(membership.deny);\n      const role'),
    ("convex/authz/index.ts", 'return role === "admin" ? allow(request, actor, scope) : deny("role_cannot_review");', 'return allow(request, actor, scope);'),
    ("convex/authz/index.ts", 'return role === "hiring_manager" ? allow(request, actor, scope)', 'return true ? allow(request, actor, scope)'),
    ("convex/authz/index.ts", 'return role === "hiring_manager" || role === "admin" ? allow(request, actor, scope)', 'return true ? allow(request, actor, scope)'),
    ("convex/authz/index.ts", 'if (role !== "admin") return deny("role_cannot_review");', ''),
    ("convex/authz/index.ts", 'if (await namedApproverOtherThan(ctx, companyId, actor.userId)) return deny("not_named_approver");', ''),
    ("convex/authz/index.ts", 'if (!named || named === userId) continue;', 'if (!named) continue;'),
    ("convex/authz/index.ts", 'if (!("deny" in membership) && membership.role === "admin") return true;', 'if (!("deny" in membership)) return true;'),
    ("convex/authz/index.ts", 'if (!("deny" in membership) && membership.role === "admin") return true;', 'return true;'),
    ("convex/authz/index.ts", 'ctx.db.query("companySettings").withIndex("by_company", (q) => q.eq("companyId", companyId)).collect()', 'ctx.db.query("companySettings").collect()'),
    ("convex/authz/index.ts", 'if (!canReview(role) && !(ownReferral && role === "hiring_manager")) return deny("role_cannot_review");', ''),
    ("convex/authz/index.ts", 'const ownReferral = request.op === "employer.inviteTallies" && request.view === "ownReferral";', 'const ownReferral = request.op === "employer.inviteTallies";'),
    ("convex/authz/index.ts", 'if (job.status !== "published" && job.status !== "closed") return deny("job_not_open");', ''),
    ("convex/authz/index.ts", ' && job.status !== "closed") return deny("job_not_open");', ') return deny("job_not_open");'),
    ("convex/authz/index.ts", 'if (!canReview(role) && !(await assignedToJob(ctx, request.jobId, actor.userId))) return deny("not_assigned_to_job");', ''),
    # (Z1 review) capabilities echo exactly the request's own fields; publishing needs an approved, verified company; grant holders stay active
    ("convex/authz/index.ts", 'for (const field of ASKED[request.op] as readonly string[]) asked[field] = (request as Record<string, unknown>)[field];', 'Object.assign(asked, request);'),
    ("convex/authz/index.ts", 'for (const field of ASKED[request.op] as readonly string[]) asked[field] = (request as Record<string, unknown>)[field];', ''),
    ("convex/authz/index.ts", '"employer.share": ["jobId", "candidateId", "hiringManagerId"],', '"employer.share": ["jobId", "candidateId"],'),
    ("convex/authz/index.ts", '"employer.interviewFeedback": ["jobId", "candidateId", "roundId", "access"],', '"employer.interviewFeedback": ["jobId", "candidateId", "roundId"],'),
    ("convex/authz/index.ts", '"employer.jobRequest": ["companyId", "access"],', '"employer.jobRequest": ["companyId"],'),
    ("convex/authz/index.ts", '"employer.inviteTallies": ["jobId", "view"],', '"employer.inviteTallies": ["jobId"],'),
    ("convex/authz/index.ts", 'if (request.access === "publish") {', 'if (false) {'),
    ("convex/authz/index.ts", '            if (!company || company.status !== "approved") return deny("company_not_approved");\n            if (!company.domainVerified)', '            if (!company) return deny("company_not_approved");\n            if (!company.domainVerified)'),
    ("convex/authz/index.ts", '            if (!company.domainVerified) return deny("company_domain_unverified");\n          }', '          }'),
    ("convex/authz/index.ts", '    if (!("deny" in holder) && canReview(holder.role)) return true;', '    return true;'),
    ("convex/authz/index.ts", '    if (!("deny" in holder) && canReview(holder.role)) return true;', '    if (!("deny" in holder)) return true;'),
    ("convex/authz/index.ts", '    if (grant.companyId !== companyId) continue;\n    // A grant', '    // A grant'),
    # (Z1) instance mode: no row or an ambiguous one is multiple; single skips operator review
    ("convex/authz/instance.ts", 'return rows.length === 1 && rows[0]!.mode === "single"', 'return rows.length >= 1 && rows[0]!.mode === "single"'),
    ("convex/authz/instance.ts", ' ? "single" : "multiple";', ' ? "single" : "single";'),
    ("convex/authz/instance.ts", 'return mode === "single" ? "domain_verification" : "operator_review";', 'return "operator_review";'),
    ("convex/authz/operatorCompanies.ts", 'if (companyApprovalRoute(await instanceMode(ctx)) !== "operator_review") throw new ConvexError("single_company_instance");', ''),
    # (Z2) rev 9 operations
    ("convex/authz/index.ts", 'new Set<Operation>(["public.status", "public.policyVersions"])', 'new Set<Operation>(["public.status", "public.policyVersions", "self.account"])'),
    ("convex/authz/index.ts", '  if (PUBLIC_OPS.has(request.op)) return allowPublic(request);\n', ''),
    ("convex/authz/index.ts", 'capability: { op: request.op, actor: null } as unknown', 'capability: { ...request, actor: null } as unknown'),
    ("convex/authz/index.ts", '    case "instance.settings":\n    case "operator.aiConfig":', '    case "operator.aiConfig":'),
    ("convex/authz/index.ts", '    case "operator.dataRequests":\n    case "operator.policies":', '    case "operator.policies":'),
    ("convex/authz/index.ts", 'return allow(request, actor, { userId: actor.userId });', 'return allow(request, actor);'),
    ("convex/authz/index.ts", '    case "self.account":\n      return allow(', '    case "self.account":\n      if (actor.role === "operator") return deny("wrong_role");\n      return allow('),
    ("convex/authz/index.ts", 'request.op === "employer.share" ||\n        request.op === "employer.candidateRequest";', 'request.op === "employer.share";'),
    ("convex/authz/index.ts", '        case "employer.humanRating":\n          return allow(request, actor, scope);', '          return allow(request, actor, scope);'),
    ("convex/authz/index.ts", '        case "employer.companyDataRequests":\n        case "employer.writingStyle":', '        case "employer.writingStyle":'),
    ("convex/authz/index.ts", '        case "employer.email":\n          return role === "admin"', '          return role === "admin"'),
    ("convex/authz/guards.ts", '    picked[field] = value;\n', ''),
    ("convex/authz/rights.ts", '    rateCandidates: "shared",', '    rateCandidates: "yes",'),
    ("convex/authz/rights.ts", '    handleCandidateRequests: "yes",\n    rateCandidates: "yes",\n    answerDataRequests: "no",', '    handleCandidateRequests: "no",\n    rateCandidates: "yes",\n    answerDataRequests: "no",'),
    ("convex/authz/rights.ts", '    manageBranding: "no",\n    manageEmail: "no",\n  }),\n  hiring_manager', '    manageBranding: "yes",\n    manageEmail: "no",\n  }),\n  hiring_manager'),
    # (Z2) guards
    ("convex/authz/guards.ts", '  if (capability.op !== op) return refuse("wrong_operation");\n', ''),
    ("convex/authz/guards.ts", 'if (!own(held, key) || held[key] !== value) return refuse("field_mismatch");', 'if (!own(held, key)) return refuse("field_mismatch");'),
    ("convex/authz/guards.ts", '  if (!actor) return refuse("no_actor");\n', ''),
    ("convex/authz/guards.ts", 'if (!own(tables.fields, op) || capability.actor?.role !== "operator") return refuse("not_operator");', 'if (capability.actor?.role !== "operator") return refuse("not_operator");'),
    ("convex/authz/guards.ts", 'if (!own(tables.fields, op) || capability.actor?.role !== "operator") return refuse("not_operator");', 'if (!own(tables.fields, op)) return refuse("not_operator");'),
    ("convex/authz/guards.ts", '    if (tables.never.includes(field)) return refuse("never");\n', ''),
    ("convex/authz/guards.ts", '    if (!listed.includes(field)) return refuse("not_listed");\n', ''),
    ("convex/authz/guards.ts", 'if (typeof value !== "number" || !Number.isFinite(value)) return refuse("wrong_kind");', 'if (typeof value !== "number") return refuse("wrong_kind");'),
    ("convex/authz/guards.ts", 'if (typeof value !== "number" || !Number.isFinite(value)) return refuse("wrong_kind");', ''),
    ("convex/authz/guards.ts", 'if (typeof value !== "string" || !DATABASE_ID.test(value)) return refuse("wrong_kind");', 'if (typeof value !== "string") return refuse("wrong_kind");'),
    ("convex/authz/guards.ts", '        if (typeof value !== "string") return refuse("wrong_kind");\n        const allowed', '        const allowed'),
    ("convex/authz/guards.ts", '        if (!allowed.includes(value)) return refuse("not_enum_value");\n', ''),
    ("convex/authz/guards.ts", 'const allowed = own(enums, field) ? enums[field]! : [];', 'const allowed = Object.values(enums).flat();'),
    ("convex/authz/guards.ts", '      } else {\n        return refuse("wrong_kind");\n      }', '      }'),
    ("convex/authz/guards.ts", '    picked[field] = value;\n', ''),
    ("convex/authz/guards.ts", '  if (!decision.allowed) throw new ConvexError(FORBIDDEN);\n  return checkOperatorResult(', '  return checkOperatorResult('),
    ("convex/authz/guards.ts", '  if (!op.startsWith("self.")) return refuse("not_self");\n', ''),
    ("convex/authz/guards.ts", 'if (!userId || userId !== capability.actor.userId) return refuse("not_own_user");', 'if (!userId) return refuse("not_own_user");'),
    ("convex/authz/guards.ts", 'return rows.filter((row) => row.userId === userId);', 'return [...rows];'),
    ("convex/authz/guards.ts", '  if (!companyId) return refuse("no_company");\n', ''),
    ("convex/authz/guards.ts", 'return rows.filter((row) => row.companyId === companyId);', 'return [...rows];'),
    ("convex/authz/contract.ts", '  _id: "id",\n', '  _id: "id",\n  requestText: "enum",\n'),
    ("convex/authz/contract.ts", '  dueAt: "number",\n', '  dueAt: "enum",\n'),
    ("convex/authz/contract.ts", '  companyId: "id",\n', '  companyId: "enum",\n'),
    ("convex/authz/contract.ts", 'export const OPERATOR_FIELD_KINDS = Object.freeze({', 'export const OPERATOR_FIELD_KINDS = ({'),
    ("convex/authz/contract.ts", 'routedTo: values("employer", "operator"),', 'routedTo: values("employer", "operator", "Please look again at my Python evidence"),'),
    ("convex/authz/contract.ts", 'area: Object.freeze(["agent", "judgment"] as const)', 'area: Object.freeze(["agent", "judgment", "both"] as const)'),
    # (Z2) operator payloads are checked at runtime, not only by type
    ("convex/authz/guards.ts", '  MADE_BY_OPERATOR_FIELDS.add(payload);\n', ''),
    ("convex/authz/guards.ts", 'return checkOperatorResult(await read(decision.capability));', 'return read(decision.capability);'),
    ("convex/authz/guards.ts", 'typeof item === "object" && item !== null && MADE_BY_OPERATOR_FIELDS.has(item);', 'typeof item === "object" && item !== null;'),
    ("convex/authz/guards.ts", 'for (const item of list) if (!made(item)) return refuse("not_operator_payload");', 'for (const item of list.slice(0, 1)) if (!made(item)) return refuse("not_operator_payload");'),
    ("convex/authz/guards.ts", '    return list as OperatorResult<T>;', '    return result;'),
    ("convex/authz/guards.ts", 'const list: readonly unknown[] = Object.freeze([...(result as readonly unknown[])]);', 'const list: readonly unknown[] = result as readonly unknown[];'),
    ("convex/authz/guards.ts", '  if (!made(result)) return refuse("not_operator_payload");\n  return result;', '  return result;'),
    ("convex/authz/guards.ts", 'return Object.freeze(picked) as OperatorPayload<Pick<T, K>>;', 'return picked as OperatorPayload<Pick<T, K>>;'),
    # (SC1) migrations: registry checks, read-only dry run, record, resume, audit; indexed queue and instance reads; composition.
    ('convex/authz/migrations.ts', '    if (!MIGRATION_ID.test(migration.id) || migration.id.length > MAX_ID_LENGTH) throw new ConvexError("migration_invalid_id");\n', ''),
    ('convex/authz/migrations.ts', 'if (seen.has(migration.id)) throw new ConvexError("migration_duplicate_id");', ''),
    ('convex/authz/migrations.ts', 'if (previous !== null && migration.id < previous) throw', 'if (previous !== null && migration.id > previous) throw'),
    ('convex/authz/migrations.ts', 'if (!Number.isInteger(size) || size < 1 || size > MAX_BATCH_SIZE)', 'if (size < 1 || size > MAX_BATCH_SIZE)'),
    ('convex/authz/migrations.ts', '|| size < 1 || size > MAX_BATCH_SIZE)', '|| size < 0 || size > MAX_BATCH_SIZE)'),
    ('convex/authz/migrations.ts', '|| size > MAX_BATCH_SIZE)', '|| size >= MAX_BATCH_SIZE)'),
    ('convex/authz/migrations.ts', '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])-\\d{2}-[a-z0-9]+(-[a-z0-9]+)*$/', '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])-\\d{2}-[a-z0-9]+(-[a-z0-9]+)*/'),
    ('convex/authz/migrations.ts', '    insert: refuse,\n', '    insert: db.insert.bind(db),\n'),
    ('convex/authz/migrations.ts', '    patch: refuse,\n', '    patch: db.patch.bind(db),\n'),
    ('convex/authz/migrations.ts', '    replace: refuse,\n', '    replace: db.replace.bind(db),\n'),
    ('convex/authz/migrations.ts', '    delete: refuse,\n', '    delete: db.delete.bind(db),\n'),
    ('convex/authz/migrations.ts', '  return Object.freeze({\n    get: db.get.bind(db),', '  return ({\n    get: db.get.bind(db),'),
    ('convex/authz/migrations.ts', 'const db = dryRun ? readOnly(ctx.db) : guarded(ctx.db);', 'const db = guarded(ctx.db);'),
    ('convex/authz/migrations.ts', '  checkRegistry(migrations);\n  const migration =', '  const migration ='),
    ('convex/authz/migrations.ts', 'if (row !== null && row.status === "done") return { done: true, skipped: true', 'if (row !== null && row.status === "done" && dryRun) return { done: true, skipped: true'),
    ('convex/authz/migrations.ts', 'Number.isInteger(result.changed) && result.changed >= 0;', 'result.changed >= 0;'),
    ('convex/authz/migrations.ts', '&& result.changed >= 0;', '&& result.changed >= -1;'),
    ('convex/authz/migrations.ts', '(result.cursor === null || typeof result.cursor === "string") &&\n', '\n'),
    ('convex/authz/migrations.ts', 'typeof result.done === "boolean" &&\n', '\n'),
    ('convex/authz/migrations.ts', 'if (!result.done && result.cursor === startedFrom) throw new ConvexError("migration_no_progress");', ''),
    ('convex/authz/migrations.ts', 'status: result.done ? "done" : "running",', 'status: "done",'),
    ('convex/authz/migrations.ts', 'const total = row.changed + result.changed;', 'const total = result.changed;'),
    ('convex/authz/migrations.ts', '    batches,\n    changed: total,', '    batches: 1,\n    changed: total,'),
    ('convex/authz/migrations.ts', '    cursor: result.cursor,\n  });', '  });'),
    ('convex/authz/migrations.ts', 'if (result.done && !dryRun) {\n    // `YYYY', 'if (result.done) {\n    // `YYYY'),
    ('convex/authz/migrations.ts', 'if (result.done && !dryRun) {\n    // `YYYY', 'if (!dryRun) {\n    // `YYYY'),
    ('convex/authz/migrations.ts', 'if (result.skipped) return { skipped: true, batches: 0, changed: 0 };', ''),
    ('convex/authz/migrations.ts', '  while (batches < maxBatches) {', '  while (batches <= maxBatches) {'),
    ('convex/authz/migrations.ts', '} else if (row.status !== "done") {\n    await ctx.db.patch(row._id, { status: "failed" });', '} else {\n    await ctx.db.patch(row._id, { status: "failed" });'),
    ('convex/authz/migrations.ts', 'await ctx.db.insert("migrations", { migrationId, dryRun, status: "failed",', 'await ctx.db.insert("migrations", { migrationId, dryRun: !dryRun, status: "failed",'),
    ('convex/authz/migrations.ts', 'const rows = await ctx.db.query("migrations").withIndex("by_creation_time").collect();', 'const rows = (await ctx.db.query("migrations").withIndex("by_creation_time").collect()).slice(1);'),
    ('convex/authz/operatorCompanies.ts', ': await ctx.db.query("companies").withIndex("by_status", (q) => q.eq("status", wanted)).collect();', ': await ctx.db.query("companies").withIndex("by_creation_time").collect();'),
    ('convex/authz/operatorCompanies.ts', 'const companies = wanted === undefined\n', 'const companies = wanted !== undefined\n'),
    ('convex/authz/instance.ts', '.withIndex("by_creation_time").take(2);', '.withIndex("by_creation_time").take(1);'),
    ('convex/schemaCompose.ts', 'if (Object.prototype.hasOwnProperty.call(tables, name)) throw', 'if (false) throw'),
    # (SC1 follow-ups) id length, smoke registry gate, real-run write guard, dry-run reset, audit detail.
    ('convex/authz/migrations.ts', 'if (!MIGRATION_ID.test(migration.id) || migration.id.length > MAX_ID_LENGTH)', 'if (!MIGRATION_ID.test(migration.id))'),
    ('convex/authz/migrations.ts', 'migration.id.length > MAX_ID_LENGTH)', 'migration.id.length >= MAX_ID_LENGTH)'),
    ('convex/authz/migrations.ts', 'return smokeMigrationEnabled(env) ? [...MIGRATIONS, SMOKE_MIGRATION] : MIGRATIONS;', 'return [...MIGRATIONS, SMOKE_MIGRATION];'),
    ('convex/authz/migrations.ts', 'return smokeMigrationEnabled(env) ? [...MIGRATIONS, SMOKE_MIGRATION] : MIGRATIONS;', 'return MIGRATIONS;'),
    ('convex/authz/migrations.ts', 'const RUNNER_ONLY_TABLES = [...LOG_TABLES, "migrations"] as const;', 'const RUNNER_ONLY_TABLES = ["migrations"] as const;'),
    ('convex/authz/migrations.ts', 'const RUNNER_ONLY_TABLES = [...LOG_TABLES, "migrations"] as const;', 'const RUNNER_ONLY_TABLES = [...LOG_TABLES] as const;'),
    ('convex/authz/logs.ts', 'export const LOG_TABLES = ["auditLog", "accessLog"] as const;', 'export const LOG_TABLES = ["auditLog"] as const;'),
    ('convex/authz/logs.ts', 'export const LOG_TABLES = ["auditLog", "accessLog"] as const;', 'export const LOG_TABLES = ["accessLog"] as const;'),
    ('convex/authz/migrations.ts', '    if (typeof table === "string" && (RUNNER_ONLY_TABLES as readonly string[]).includes(table)) throw new ConvexError("migration_write_refused");\n', ''),
    ('convex/authz/migrations.ts', '    if (typeof id === "string" && RUNNER_ONLY_TABLES.some((name) => db.normalizeId(name, id) !== null)) throw new ConvexError("migration_write_refused");\n', ''),
    ('convex/authz/migrations.ts', '    if (args.length >= withTable) check(args[0], args[1]);\n    else check(null, args[0]);', '    check(null, args[0]);'),
    ('convex/authz/migrations.ts', '    patch: byId("patch", 3),', '    patch: db.patch.bind(db),'),
    ('convex/authz/migrations.ts', '    replace: byId("replace", 3),', '    replace: db.replace.bind(db),'),
    ('convex/authz/migrations.ts', '    delete: byId("delete", 2),', '    delete: db.delete.bind(db),'),
    ('convex/authz/migrations.ts', '      check(table, null);\n', ''),
    ('convex/authz/migrations.ts', '  return Object.freeze({\n    get: db.get.bind(db),\n    query: db.query.bind(db),\n    normalizeId: db.normalizeId.bind(db),\n    system: db.system,\n    insert: async (table', '  return ({\n    get: db.get.bind(db),\n    query: db.query.bind(db),\n    normalizeId: db.normalizeId.bind(db),\n    system: db.system,\n    insert: async (table'),
    ('convex/authz/migrations.ts', 'const db = dryRun ? readOnly(ctx.db) : guarded(ctx.db);', 'const db = dryRun ? readOnly(ctx.db) : ctx.db;'),
    ('convex/authz/migrations.ts', '  if (row === null) return;\n  await ctx.db.patch(row._id, { status: "running", started: Date.now(), finished: null, batches: 0, changed: 0, cursor: null });', '  if (row === null || row.status === "done") return;\n  await ctx.db.patch(row._id, { status: "running", started: Date.now(), finished: null, batches: 0, changed: 0, cursor: null });'),
    ('convex/authz/migrations.ts', '{ status: "running", started: Date.now(), finished: null, batches: 0, changed: 0, cursor: null });\n}', '{ status: "running", started: Date.now(), finished: null, batches: 0, changed: 0 });\n}'),
    ('convex/authz/migrations.ts', '  const row = await record(ctx, migrationId, true);\n  if (row === null) return;', '  const row = await record(ctx, migrationId, false);\n  if (row === null) return;'),
    ('convex/authz/migrations.ts', '    if (dryRun) await ctx.runMutation(internal.authz.migrations.startDryRun, { migrationId });\n', ''),
    ('convex/authz/migrations.ts', 'const reason = `version ${migrationId.slice(0, 13)}; name ${migrationId.slice(14)}; changed ${total}`;', 'const reason = `version ${migrationId.slice(0, 13)}; name ${migrationId.slice(14)}; changed ${result.changed}`;'),
    ('convex/authz/migrations.ts', '    known(migrationId);\n    await resetDryRun(ctx, migrationId);', '    await resetDryRun(ctx, migrationId);'),
    ('convex/authz/migrationSmoke.ts', 'return env.TRUTHBOARD_MIGRATION_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);', 'return isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);'),
    ('convex/authz/migrationSmoke.ts', 'return env.TRUTHBOARD_MIGRATION_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);', 'return env.TRUTHBOARD_MIGRATION_SMOKE === "1" && !realIssuerConfigured(env);'),
    ('convex/authz/migrationSmoke.ts', 'return env.TRUTHBOARD_MIGRATION_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);', 'return env.TRUTHBOARD_MIGRATION_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL);'),
    ('convex/authz/migrationSmoke.ts', 'return env.TRUTHBOARD_MIGRATION_SMOKE === "1" && isLoopbackUrl', 'return Boolean(env.TRUTHBOARD_MIGRATION_SMOKE) && isLoopbackUrl'),
    ('convex/authz/migrationSmoke.ts', '      if (company.nameKey !== undefined) continue;\n', ''),
    # (RL1 review) resetSmoke: gated, only the smoke records and the smoke companies, keyed or not.
    ('convex/authz/migrations.ts', '    if (!smokeMigrationEnabled(process.env)) throw new ConvexError("migration_smoke_disabled");\n    // At most two', '    // At most two'),
    ('convex/authz/migrations.ts', '    for (const row of rows) await ctx.db.delete(row._id);\n', ''),
    ('convex/authz/migrations.ts', 'companies: await deleteSmokeCompanies(ctx.db) };', 'companies: 0 };'),
    ('convex/authz/migrationSmoke.ts', 'for (const nameKey of [companyNameKey(name), undefined]) {', 'for (const nameKey of [companyNameKey(name)]) {'),
    ('convex/authz/migrationSmoke.ts', 'for (const nameKey of [companyNameKey(name), undefined]) {', 'for (const nameKey of [undefined]) {'),
    ('convex/authz/migrationSmoke.ts', 'if (company.name !== name || company.website !== SMOKE_WEBSITE) continue;', 'if (company.website !== SMOKE_WEBSITE) continue;'),
    ('convex/authz/migrationSmoke.ts', 'if (company.name !== name || company.website !== SMOKE_WEBSITE) continue;', 'if (company.name !== name) continue;'),
    ('convex/authz/migrationSmoke.ts', '        await db.delete(company._id);\n', ''),
    # (RL1) token bucket: limit checks, key, refill, cap, refusal, message; concurrency smoke gate.
    ('convex/authz/rateLimit.ts', 'const ok = RATE_LIMIT_USE.test(use) &&\n', 'const ok =\n'),
    ('convex/authz/rateLimit.ts', 'Number.isInteger(limit.capacity) && limit.capacity >= 1', 'limit.capacity >= 1'),
    ('convex/authz/rateLimit.ts', 'limit.capacity >= 1 && limit.capacity <= MAX_CAPACITY', 'limit.capacity >= 0 && limit.capacity <= MAX_CAPACITY'),
    ('convex/authz/rateLimit.ts', 'limit.capacity <= MAX_CAPACITY &&', 'limit.capacity < MAX_CAPACITY &&'),
    ('convex/authz/rateLimit.ts', 'Number.isInteger(limit.refillEveryMs) && limit.refillEveryMs >= MIN_REFILL_MS;', 'limit.refillEveryMs >= MIN_REFILL_MS;'),
    ('convex/authz/rateLimit.ts', 'limit.refillEveryMs >= MIN_REFILL_MS;', 'limit.refillEveryMs > 0;'),
    ('convex/authz/rateLimit.ts', '  checkLimit(use, limit);\n  if (global !== undefined) checkLimit(use, global);\n', '  if (global !== undefined) checkLimit(use, global);\n'),
    ('convex/authz/rateLimit.ts', 'subject.length === 0 || subject.length > MAX_SUBJECT_LENGTH)', 'subject.length > MAX_SUBJECT_LENGTH)'),
    ('convex/authz/rateLimit.ts', 'subject.length > MAX_SUBJECT_LENGTH) throw', 'subject.length >= MAX_SUBJECT_LENGTH) throw'),
    ('convex/authz/rateLimit.ts', 'if (!Number.isInteger(cost) || cost < 1 || cost > limit.capacity ||', 'if (cost < 1 || cost > limit.capacity ||'),
    ('convex/authz/rateLimit.ts', 'cost < 1 || cost > limit.capacity ||', 'cost < 0 || cost > limit.capacity ||'),
    ('convex/authz/rateLimit.ts', '|| cost > limit.capacity ||', '|| cost > limit.capacity + 1 ||'),
    ('convex/authz/rateLimit.ts', '  if (!Number.isFinite(now)) throw new ConvexError("rate_limit_invalid_time");\n', ''),
    ('convex/authz/rateLimit.ts', '`${use}\\u0000${subject}`', '`${use}.${subject}`'),
    ('convex/authz/rateLimit.ts', '`${use}\\u0000${subject}`', '`${subject}`'),
    ('convex/authz/rateLimit.ts', 'Math.max(0, now - bucket.updatedAt)', 'now - bucket.updatedAt'),
    ('convex/authz/rateLimit.ts', 'Math.min(limit.capacity, bucket.tokens + elapsed / limit.refillEveryMs)', 'bucket.tokens + elapsed / limit.refillEveryMs'),
    ('convex/authz/rateLimit.ts', 'bucket.tokens + elapsed / limit.refillEveryMs)', 'bucket.tokens + elapsed * limit.refillEveryMs)'),
    ('convex/authz/rateLimit.ts', '    ? limit.capacity\n    : Math.min', '    ? limit.capacity - 1\n    : Math.min'),
    ('convex/authz/rateLimit.ts', 'if (available < cost) return', 'if (available <= cost - 1) return'),
    ('convex/authz/rateLimit.ts', 'retryAfterMs: Math.ceil((cost - available) * limit.refillEveryMs)', 'retryAfterMs: limit.refillEveryMs'),
    ('convex/authz/rateLimit.ts', 'const tokens = available - cost;', 'const tokens = available;'),
    ('convex/authz/rateLimit.ts', 'const updatedAt = bucket === null ? now : Math.max(now, bucket.updatedAt);', 'const updatedAt = now;'),
    ('convex/authz/rateLimit.ts', 'Math.min(...granted.map((p) => Math.floor(p.tokens)))', 'Math.min(...granted.map((p) => p.tokens))'),
    ('convex/authz/rateLimit.ts', 'Math.min(...granted.map((p) => Math.floor(p.tokens)))', 'Math.max(...granted.map((p) => Math.floor(p.tokens)))'),
    # (RL1 review) global ceilings, both-or-neither, the attempt helper and its outcome check.
    ('convex/authz/rateLimit.ts', '    if (rule.global !== undefined) checkLimit(use, rule.global);\n', ''),
    ('convex/authz/rateLimit.ts', '  if (global !== undefined) checkLimit(use, global);\n  if (typeof subject', '  if (typeof subject'),
    ('convex/authz/rateLimit.ts', '|| (global !== undefined && cost > global.capacity)) {', ') {'),
    ('convex/authz/rateLimit.ts', '  if (global !== undefined) plans.push(await plan(ctx, await globalKey(use), global, cost, now));\n', ''),
    ('convex/authz/rateLimit.ts', 'if (waits.length > 0) return { ok: false, retryAfterMs: Math.max(...waits) };', 'if (waits.length > 0) return { ok: false, retryAfterMs: Math.min(...waits) };'),
    ('convex/authz/rateLimit.ts', 'if (waits.length > 0) return', 'if (waits.length > 1) return'),
    ('convex/authz/rateLimit.ts', '  for (const p of granted) await commit(ctx, p);\n', '  await commit(ctx, granted[0]!);\n'),
    ('convex/authz/rateLimit.ts', '  if (!shaped) throw new ConvexError("rate_limit_bad_outcome");\n', ''),
    ('convex/authz/rateLimit.ts', 'typeof outcome === "object" && outcome !== null &&', 'typeof outcome === "object" &&'),
    ('convex/authz/rateLimit.ts', '((outcome as { ok?: unknown }).ok === true ||', '((outcome as { ok?: unknown }).ok !== false ||'),
    ('convex/authz/rateLimit.ts', '&& (outcome as { reason: string }).reason.length > 0))', '))'),
    ('convex/authz/rateLimit.ts', 'typeof (outcome as { reason?: unknown }).reason === "string" &&', ''),
    ('convex/authz/rateLimit.ts', '  if (rule === undefined) throw new ConvexError("rate_limit_unknown_use");\n', ''),
    ('convex/authz/rateLimit.ts', 'global: rule.global, cost }, attempt);', 'cost }, attempt);'),
    ('convex/authz/rateLimit.ts', 'const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000));', 'const retryAfterSeconds = Math.round(retryAfterMs / 1000);'),
    ('convex/authz/rateLimit.ts', 'const minutes = Math.ceil(retryAfterSeconds / 60);', 'const minutes = Math.round(retryAfterSeconds / 60);'),
    ('convex/authz/rateLimit.ts', 'const unit = minutes === 1 ? "minute" : "minutes";', 'const unit = "minutes";'),
    ('convex/authz/rateLimit.ts', 'const available = bucket === null || now >= bucket.fullAt', 'const available = bucket === null'),
    ('convex/authz/rateLimit.ts', 'const available = bucket === null || now >= bucket.fullAt', 'const available = bucket === null || now > bucket.fullAt'),
    ('convex/authz/rateLimit.ts', 'const fullAt = updatedAt + Math.ceil((limit.capacity - tokens) * limit.refillEveryMs);', 'const fullAt = updatedAt + Math.floor((limit.capacity - tokens) * limit.refillEveryMs);'),
    ('convex/authz/rateLimit.ts', 'const fullAt = updatedAt + Math.ceil((limit.capacity - tokens) * limit.refillEveryMs);', 'const fullAt = now + Math.ceil((limit.capacity - tokens) * limit.refillEveryMs);'),
    ('convex/authz/rateLimit.ts', 'const fullAt = updatedAt + Math.ceil((limit.capacity - tokens) * limit.refillEveryMs);', 'const fullAt = updatedAt + Math.ceil(limit.capacity * limit.refillEveryMs);'),
    ('convex/authz/rateLimit.ts', 'if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_SWEEP_BATCH)', 'if (batchSize < 1 || batchSize > MAX_SWEEP_BATCH)'),
    ('convex/authz/rateLimit.ts', '|| batchSize < 1 || batchSize > MAX_SWEEP_BATCH)', '|| batchSize < 0 || batchSize > MAX_SWEEP_BATCH)'),
    ('convex/authz/rateLimit.ts', '|| batchSize > MAX_SWEEP_BATCH) throw', '|| batchSize > MAX_SWEEP_BATCH + 1) throw'),
    ('convex/authz/rateLimit.ts', '  if (!Number.isFinite(now)) throw new ConvexError("rate_limit_invalid_time");\n  const full', '  const full'),
    ('convex/authz/rateLimit.ts', 'q.lte("fullAt", now)', 'q.lt("fullAt", now)'),
    ('convex/authz/rateLimit.ts', 'q.lte("fullAt", now)', 'q.lte("fullAt", now + 1)'),
    ('convex/authz/rateLimit.ts', '.take(batchSize + 1);', '.take(batchSize);'),
    ('convex/authz/rateLimit.ts', 'const batch = full.slice(0, batchSize);', 'const batch = full;'),
    ('convex/authz/rateLimit.ts', '  for (const bucket of batch) await ctx.db.delete(bucket._id);\n', ''),
    ('convex/authz/rateLimit.ts', 'more: full.length > batchSize }', 'more: full.length >= batchSize }'),
    ('convex/authz/rateLimit.ts', 'export const DEFAULT_SWEEP_BATCH = 100;', 'export const DEFAULT_SWEEP_BATCH = 101;'),
    ('convex/authz/rateLimit.ts', 'handler: (ctx, { batchSize }) => sweepFullBuckets(ctx, { batchSize }),', 'handler: (ctx) => sweepFullBuckets(ctx, {}),'),
    ('convex/authz/rateLimit.ts', '  if (!decision.ok) throw new ConvexError(rateLimitedError(decision.retryAfterMs));\n', ''),
    ('convex/authz/rateLimitSmoke.ts', 'return env.TRUTHBOARD_RATE_LIMIT_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);', 'return isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);'),
    ('convex/authz/rateLimitSmoke.ts', 'return env.TRUTHBOARD_RATE_LIMIT_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);', 'return env.TRUTHBOARD_RATE_LIMIT_SMOKE === "1" && !realIssuerConfigured(env);'),
    ('convex/authz/rateLimitSmoke.ts', 'return env.TRUTHBOARD_RATE_LIMIT_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);', 'return env.TRUTHBOARD_RATE_LIMIT_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL);'),
    ('convex/authz/rateLimitSmoke.ts', '    requireEnabled();\n    const decision', '    const decision'),
    ('convex/authz/rateLimitSmoke.ts', '    requireEnabled();\n    if (!Number.isInteger(attempts)', '    if (!Number.isInteger(attempts)'),
    ('convex/authz/rateLimitSmoke.ts', 'const granted = results.filter((r) => r.status === "fulfilled" && r.value).length;', 'const granted = results.filter((r) => r.status === "fulfilled").length;'),
    ('convex/authz/e2eSeed.ts', 'q.eq("nameKey", companyNameKey(SEED_COMPANY))', 'q.eq("nameKey", SEED_COMPANY)'),
    ('convex/authz/e2eSeed.ts', 'const existing = sameKey.find((c) => c.name === SEED_COMPANY);', 'const existing = undefined;'),
    # (Z2) request enums, closed jobs for candidate requests
    ("convex/authz/index.ts", '  if (!requestFieldsValid(request)) return deny("invalid_request");\n', ''),
    ("convex/authz/index.ts", 'const closed = await jobOpenForCandidates(ctx, job, request.op === "employer.candidateRequest");', 'const closed = await jobOpenForCandidates(ctx, job, true);'),
    ("convex/authz/index.ts", 'const closed = await jobOpenForCandidates(ctx, job, request.op === "employer.candidateRequest");', 'const closed = await jobOpenForCandidates(ctx, job);'),
    ("convex/authz/index.ts", '!(alsoClosed && job.status === "closed")', '!alsoClosed'),
    # (Z1) the roles matrix
    ("convex/authz/rights.ts", 'return Object.prototype.hasOwnProperty.call(MATRIX, role) ? MATRIX[role] : NONE;', 'return MATRIX[role] ?? NONE;'),
    ("convex/authz/rights.ts", '  hiring_manager: Object.freeze({\n    readEvidence: "shared",', '  hiring_manager: ({\n    readEvidence: "shared",'),
    ("convex/authz/rights.ts", '    readEvidence: "shared",\n    reveal: "no",', '    readEvidence: "yes",\n    reveal: "no",'),
    ("convex/authz/rights.ts", '    readEvidence: "shared",\n    reveal: "no",', '    readEvidence: "shared",\n    reveal: "yes",'),
    ("convex/authz/rights.ts", '    readJobRequests: "no",\n    approveJobRequests: "no",', '    readJobRequests: "no",\n    approveJobRequests: "yes",'),
    ("convex/authz/rights.ts", '    seeResultsSummary: "no",\n    seeInviteTallies: "yes",', '    seeResultsSummary: "yes",\n    seeInviteTallies: "yes",'),
    ("convex/authz/rights.ts", '    readInterviewFeedback: "assignedRound",', '    readInterviewFeedback: "yes",'),
    ("convex/authz/rights.ts", '    seeOwnReferralCounts: "assignedJob",', '    seeOwnReferralCounts: "yes",'),
    ("convex/authz/rights.ts", '    readJobRequests: "own",', '    readJobRequests: "yes",'),
    ("convex/authz/rights.ts", '    seeOwnReferralCounts: "yes",\n    manageSettings: "yes",', '    seeOwnReferralCounts: "yes",\n    manageSettings: "no",'),
    ("convex/authz/operators.ts", 'if (user.role === "candidate" || candidateData) throw new ConvexError("has_candidate_data");', ""),
    ("convex/authz/operators.ts", 'if (user.role === "candidate" || candidateData)', 'if (user.role === "candidate")'),
    ("convex/authz/operators.ts", 'if (memberships.some((m) => m.status === "active")) throw new ConvexError("has_company_membership");', ""),
    ("convex/authz/operators.ts", 'if (!trimmed) throw new ConvexError("reason_required");', ""),
    ("convex/authz/operators.ts", 'if (user.role === "operator") throw new ConvexError("already_operator");', ""),
    ("convex/authz/operators.ts", 'if (user.role !== "operator") throw new ConvexError("not_operator");', ""),
    ("convex/authz/operators.ts", 'action: "operator.grant"', 'action: "operator.other"'),
    ("convex/authz/operators.ts", 'await ctx.db.patch(user._id, { role: "operator" });', ""),
    ("convex/authz/operators.ts", 'reason: why });\n  },\n});\n\nexport const revoke', 'reason });\n  },\n});\n\nexport const revoke'),
    ("convex/authz/index.ts", 'return actor.role === "operator" ? allow(request, actor) : deny("wrong_role");', 'return allow(request, actor);'),
    ("convex/authz/operatorCompanies.ts", 'if (!decision.allowed) throw new ConvexError(FORBIDDEN);', ""),
    ("convex/authz/operatorCompanies.ts", 'if (!trimmed) throw new ConvexError("reason_required");', ""),
    ("convex/authz/operatorCompanies.ts", 'const trimmed = reason.trim();', 'const trimmed = reason;'),
    ("convex/authz/operatorCompanies.ts", 'if (membership.status === "active") active[membership.role] += 1;', 'if (true) active[membership.role] += 1;'),
    ("convex/authz/operatorCompanies.ts", 'if (company.status !== "unreviewed" && company.status !== "needs-info") throw new ConvexError("invalid_transition");', 'if (company.status === "suspended") throw new ConvexError("invalid_transition");'),
    ("convex/authz/operatorCompanies.ts", 'if (company.status !== "unreviewed" && company.status !== "needs-info") throw new ConvexError("invalid_transition");', 'if (company.status !== "unreviewed") throw new ConvexError("invalid_transition");'),
    ("convex/authz/operatorCompanies.ts", 'await ctx.db.patch(companyId, { status: outcome });', ''),
    ("convex/authz/operatorCompanies.ts", '!Number.isInteger(quota) || ', ''),
    ("convex/authz/operatorCompanies.ts", 'quota < REVEAL_QUOTA_BOUNDS.min || ', ''),
    ("convex/authz/operatorCompanies.ts", ' || quota > REVEAL_QUOTA_BOUNDS.max', ''),
    ("convex/authz/operatorCompanies.ts", 'await ctx.db.patch(companyId, { revealQuota: quota + 0 });', ''),
    ("convex/authz/operatorCompanies.ts", 'if (company.status === "suspended") throw new ConvexError("invalid_transition");', ''),
    ("convex/authz/operatorCompanies.ts", 'statusBeforeSuspension: company.status });', '});'),
    ("convex/authz/operatorCompanies.ts", 'await ctx.db.patch(grant._id as Id<"revealGrants">, { status: "revoked" });', 'await ctx.db.patch(grant._id as Id<"revealGrants">, { status: "active" });'),
    ("convex/authz/operatorCompanies.ts", 'const active = await ctx.db.query("revealGrants").withIndex("by_company", (q) => q.eq("companyId", companyId).eq("status", "active")).collect();', 'const active = await ctx.db.query("revealGrants").collect();'),
    ("convex/authz/operatorCompanies.ts", 'if (company.status !== "suspended") throw new ConvexError("invalid_transition");', ''),
    ("convex/authz/operatorCompanies.ts", 'company.statusBeforeSuspension ?? "needs-info"', 'company.statusBeforeSuspension ?? "approved"'),
    ("convex/authz/operatorCompanies.ts", 'company.statusBeforeSuspension ?? "needs-info"', '"approved"'),
    ("convex/authz/operatorCompanies.ts", ', statusBeforeSuspension: undefined });', ' });'),
    ("convex/authz/operatorCompanies.ts", '    await revokeActiveGrants(ctx, companyId);\n    await ctx.db.patch(companyId, { status: company.statusBeforeSuspension', '    await ctx.db.patch(companyId, { status: company.statusBeforeSuspension'),
    ("convex/authz/operatorCompanies.ts", 'revealQuota: quota + 0', 'revealQuota: quota'),
    ("convex/authz/operatorCompanies.ts", '    await revokeActiveGrants(ctx, companyId);\n    await appendAudit(ctx, { actorId: actor.userId, action: "company.suspend"', '    await appendAudit(ctx, { actorId: actor.userId, action: "company.suspend"'),
    ("convex/authz/candidate.ts", 'if (!decision.allowed) throw new ConvexError(FORBIDDEN);', ""),
    # identity adapter (ID1): token to claims, the stand-in guard, webhook verification and idempotency, identity links
    ("convex/identity/resolveSession.ts", 'const provider = providerForIssuer(identity.issuer, process.env);', 'const provider = providerForIssuer(identity.issuer, process.env) ?? "stand-in";'),
    ("convex/identity/resolveSession.ts", 'if (deleted) return ANONYMOUS;', ''),
    ("convex/identity/resolveSession.ts", 'const link = await findLink(ctx, provider, identity.subject);', 'const link = await ctx.db.query("identities").filter((q) => q.eq(q.field("tokenIdentifier"), identity.tokenIdentifier)).unique();'),
    ("convex/identity/resolveSession.ts", '.withIndex("by_provider_subject", (q) => q.eq("provider", provider).eq("subject", subject))\n    .unique();', '.withIndex("by_provider_subject", (q) => q.eq("provider", provider).eq("subject", subject))\n    .first();'),
    ("convex/identity/standInAdapter.ts", 'if (!isInvitableRole(companyRole)) throw new IdentityAdapterError("invalid_role");', ''),
    ("convex/identity/standInAdapter.ts", 'if (!key || key.length < MIN_KEY_BYTES) {', 'if (!key) {'),
    ("convex/identity/standInAdapter.ts", 'secret.startsWith(SECRET_PREFIX) ? decodeBase64(secret.slice(SECRET_PREFIX.length)) : null', 'decodeBase64(secret.slice(SECRET_PREFIX.length))'),
    ("convex/identity/standInAdapter.ts", 'ownsIssuer: (issuer) => sameIssuer(issuer, STAND_IN_ISSUER),', 'ownsIssuer: (issuer) => issuer === STAND_IN_ISSUER,'),
    ("convex/identity/adapter.ts", '(INVITABLE_ROLES as readonly unknown[]).includes(role)', 'typeof role === "string"'),
    ("convex/authz/operators.ts", 'if (await isDeleted(ctx, { provider, subject })) throw new ConvexError("identity_deleted");', ''),
    ("convex/authz/operators.ts", "    // No deleted-subject check here: a deleted person's operator role must still be removable.\n", '    if (await isDeleted(ctx, { provider, subject })) throw new ConvexError("identity_deleted");\n'),
    ("convex/authz/operators.ts", 'const link = await findLink(ctx, provider, subject);', 'const link = await findLink(ctx, provider, "x");'),
    ("convex/identity/resolveSession.ts", 'if (!user) return ANONYMOUS;', 'if (!user) return { state: "needs-role", provider, subject: identity.subject, tokenIdentifier: identity.tokenIdentifier };'),
    ("convex/identity/resolveSession.ts", '.eq("type", "user.deleted").eq("subject", identity.subject))', '.eq("type", "user.deleted"))'),
    ("convex/identity/authProviders.ts", 'return isStandInAllowed(env) ? "stand-in" : null;', 'return "stand-in";'),
    ("convex/identity/authProviders.ts", 'return withoutTrailingSlash(issuer) === withoutTrailingSlash(expected);', 'return issuer.startsWith(withoutTrailingSlash(expected));'),
    ("convex/identity/authProviders.ts", 'return withoutTrailingSlash(issuer) === withoutTrailingSlash(expected);', 'return issuer === expected;'),
    ("convex/identity/authProviders.ts", 'if (!env.TRUTHBOARD_STAND_IN_JWKS) {', 'if (false) {'),
    ("convex/identity/authProviders.ts", 'if (clerkIssuer && !isDevelopmentClerkIssuer(clerkIssuer)) {', 'if (false) {'),
    ("convex/identity/standInAdapter.ts", 'assertStandInAllowed(env);\n  const signingKey', 'const signingKey'),
    ("convex/identity/standInAdapter.ts", 'if (Math.abs(nowMs / 1000 - seconds) > TOLERANCE_SECONDS) return null;', ''),
    ("convex/identity/standInAdapter.ts", 'if (mac && (await crypto.subtle.verify("HMAC", key, mac, signed))) verified = true;', 'if (mac) verified = true;'),
    ("convex/identity/standInAdapter.ts", 'if (!verified) return null;', ''),
    ("convex/identity/standInAdapter.ts", 'if (version !== "v1" || !value) continue;', 'if (!value) continue;'),
    ("convex/identity/standInAdapter.ts", 'if (typeof subject !== "string" || subject.length === 0) return null;', ''),
    ("convex/identity/standInAdapter.ts", 'return profile.photoUrl === undefined ? { name: profile.name } : { name: profile.name, photoUrl: profile.photoUrl };', 'return profile;'),
    ("convex/identity/standInAdapter.ts", 'existing.organizationId === organizationId && existing.email === normalized && existing.status === "pending"', 'existing.organizationId === organizationId && existing.email === normalized'),
    ("convex/identity/standInAdapter.ts", 'existing.organizationId === organizationId && existing.email === normalized && existing.status === "pending"', 'existing.email === normalized && existing.status === "pending"'),
    ("convex/identity/standInAdapter.ts", 'if (!organizations.has(organizationId)) throw new IdentityAdapterError("organization_not_found");', ''),
    ("convex/identity/adapter.ts", 'at !== trimmed.lastIndexOf("@") || ', ''),
    ("convex/identity/adapter.ts", ' || /\\s/.test(trimmed)', ''),
    ("convex/identity/webhooks.ts", 'if (seen) return { outcome: "duplicate" };', ''),
    ("convex/identity/webhooks.ts", '.eq("provider", event.provider).eq("eventId", event.eventId))', '.eq("provider", event.provider))'),
    ("convex/identity/session.ts", '    await ctx.db.insert("identities", {', '    if (false) await ctx.db.insert("identities", {'),
    # candidate domain: guards on every public function, tenant scope, cap, revise clearing, server-side hashes
    ("convex/candidate/receipts.ts", 'handler: async (ctx) => {\n    const { candidateId } = await requireCandidate(ctx);\n    return ctx.db.query("receipts")', 'handler: async (ctx) => {\n    const { candidateId } = { candidateId: undefined as any };\n    return ctx.db.query("receipts")'),
    ("convex/candidate/receipts.ts", 'const { candidateId } = await requireCandidate(ctx);\n    const rows = await ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();\n    const approved = rows.filter', 'const { candidateId } = { candidateId: undefined as any };\n    const rows = await ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();\n    const approved = rows.filter'),
    ("convex/candidate/receipts.ts", 'handler: async (ctx, { receiptId, viewHash }) => {\n    const { candidateId } = await requireCandidate(ctx);', 'handler: async (ctx, { receiptId, viewHash }) => {\n    const { candidateId } = { candidateId: undefined as any };'),
    ("convex/candidate/receipts.ts", 'const { candidateId } = await requireCandidate(ctx);\n    const row = await owned(ctx, candidateId, receiptId);\n    const next = coreCall(() => rejectCore(', 'const { candidateId } = { candidateId: undefined as any };\n    const row = await owned(ctx, candidateId, receiptId);\n    const next = coreCall(() => rejectCore('),
    ("convex/candidate/receipts.ts", 'const { candidateId } = await requireCandidate(ctx);\n    const row = await owned(ctx, candidateId, receiptId);\n    const next = coreCall(() => withdrawCore(', 'const { candidateId } = { candidateId: undefined as any };\n    const row = await owned(ctx, candidateId, receiptId);\n    const next = coreCall(() => withdrawCore('),
    ("convex/candidate/receipts.ts", 'const { candidateId } = await requireCandidate(ctx);\n    const row = await owned(ctx, candidateId, receiptId);\n    const next = coreCall(() => invalidateCore(', 'const { candidateId } = { candidateId: undefined as any };\n    const row = await owned(ctx, candidateId, receiptId);\n    const next = coreCall(() => invalidateCore('),
    ("convex/candidate/receipts.ts", 'handler: async (ctx, { receiptId, claim: requested, excerptIds }) => {\n    const { candidateId } = await requireCandidate(ctx);', 'handler: async (ctx, { receiptId, claim: requested, excerptIds }) => {\n    const { candidateId } = { candidateId: undefined as any };'),
    ("convex/candidate/excerpts.ts", 'const { candidateId } = await requireCandidate(ctx);', 'const { candidateId } = { candidateId: undefined as any };'),
    ("convex/candidate/receipts.ts", 'if (!row || row.candidateId !== candidateId) throw new ConvexError("not_found");', 'if (!row) throw new ConvexError("not_found");'),
    ("convex/candidate/receipts.ts", 'return ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();\n  },\n});\n\nexport const checkApprovalCapacity', 'return ctx.db.query("receipts").collect();\n  },\n});\n\nexport const checkApprovalCapacity'),
    ("convex/candidate/receipts.ts", 'const rows = await ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();\n    const approved = rows.filter', 'const rows = await ctx.db.query("receipts").collect();\n    const approved = rows.filter'),
    ("convex/candidate/receipts.ts", 'const rows = await ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();\n    const capacity', 'const rows = await ctx.db.query("receipts").collect();\n    const capacity'),
    ("convex/candidate/excerpts.ts", '.withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect();', '.collect();'),
    ("convex/candidate/receipts.ts", 'e !== null && e.candidateId === candidateId && e.sourceId === row.sourceId', 'e !== null && e.sourceId === row.sourceId'),
    ("convex/candidate/receipts.ts", 'e !== null && e.candidateId === candidateId && e.sourceId === row.sourceId', 'e !== null && e.candidateId === candidateId'),
    ("convex/candidate/receipts.ts", 'if (excerpts.length !== excerptIds.length) throw new ConvexError("not_found");', ''),
    ("convex/candidate/receipts.ts", 'if (!capacity.ok) throw new ConvexError(capacity.reason);', ''),
    ("convex/candidate/receipts.ts", 'checkCapacityCore(rows.filter((r) => r.state === "approved").map((r) => r._id), row._id)', 'checkCapacityCore(rows.map((r) => r._id), row._id)'),
    ("convex/candidate/receipts.ts", 'const approved = rows.filter((r) => r.state === "approved").map((r) => r._id);', 'const approved = rows.map((r) => r._id);'),
    ("convex/candidate/receipts.ts", 'state: next.state, validation: null, assessment: undefined, updatedAt: Date.now() });', 'state: next.state, assessment: undefined, updatedAt: Date.now() });'),
    ("convex/candidate/receipts.ts", 'validation: null, assessment: undefined, updatedAt: Date.now() });', 'validation: null, updatedAt: Date.now() });'),
    ("convex/candidate/receipts.ts", 'const viewHash = await viewHashFor(claim, excerpts);', 'const viewHash = "fixed";'),
    ("convex/candidate/receipts.ts", 'const inputsHash = await inputsHashFor(excerpts);', 'const inputsHash = "fixed";'),
    ("convex/candidate/receipts.ts", 'await ctx.db.patch(receiptId, { state: next.state, updatedAt: Date.now() });\n    return { ...row, state: next.state };\n  },\n});\n\nexport const reject', 'return { ...row, state: next.state };\n  },\n});\n\nexport const reject'),
    ("convex/candidate/hashes.ts", '["view", claim, excerpts.map((e) => [e.location, e.text, e.snapshotHash])]', '["view", excerpts.map((e) => [e.location, e.text, e.snapshotHash])]'),
    ("convex/candidate/hashes.ts", '["view", claim, excerpts.map((e) => [e.location, e.text, e.snapshotHash])]', '["view", claim, excerpts.map((e) => [e.location, e.snapshotHash])]'),
    ("convex/candidate/hashes.ts", '["view", claim, excerpts.map((e) => [e.location, e.text, e.snapshotHash])]', '["view", claim, excerpts.map((e) => [e.text, e.snapshotHash])]'),
    ("convex/candidate/hashes.ts", '["view", claim, excerpts.map((e) => [e.location, e.text, e.snapshotHash])]', '["view", claim, excerpts.map((e) => [e.location, e.text])]'),
    ("convex/candidate/hashes.ts", '\n    .sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : String(a[0]) > String(b[0]) ? 1 : 0));', ';'),
    ("convex/candidate/hashes.ts", '[e._id, e.snapshotHash, e.location,', '[e.snapshotHash, e.location,'),
    ("convex/candidate/hashes.ts", 'e.snapshotHash, e.location, e.effectiveDate,', 'e.snapshotHash, e.effectiveDate,'),
    ("convex/candidate/hashes.ts", 'e.location, e.effectiveDate, e.dateCandidates', 'e.location, e.dateCandidates'),
    ("convex/candidate/hashes.ts", 'e.effectiveDate, e.dateCandidates.map((c) => [c.kind, c.date])]', 'e.effectiveDate]'),
    ("convex/candidate/hashes.ts", '[c.kind, c.date]', '[c.date]'),
    ("convex/candidate/hashes.ts", '[c.kind, c.date]', '[c.kind]'),
    # C2a link-source ingestion: guards, scope, cap, refresh, apply, removal, fetch, extraction, limits
    ("convex/candidate/sources.ts", 'const { candidateId } = await requireCandidate(ctx);\n    const valid = validateGenericHttpsUrl(url);', 'const { candidateId } = { candidateId: "forged" as any };\n    const valid = validateGenericHttpsUrl(url);'),
    ("convex/candidate/sources.ts", 'handler: async (ctx, { sourceId }) => {\n    const { candidateId } = await requireCandidate(ctx);\n    const source = await ctx.db.get(sourceId);\n    if (!source || source.candidateId !== candidateId) throw new ConvexError("not_found");\n    if (source.kind !== "link"', 'handler: async (ctx, { sourceId }) => {\n    const { candidateId } = { candidateId: "forged" as any };\n    const source = await ctx.db.get(sourceId);\n    if (!source || source.candidateId !== candidateId) throw new ConvexError("not_found");\n    if (source.kind !== "link"'),
    ("convex/candidate/sources.ts", 'handler: async (ctx, { sourceId }) => {\n    const { candidateId } = await requireCandidate(ctx);\n    const source = await ctx.db.get(sourceId);\n    if (!source || source.candidateId !== candidateId) throw new ConvexError("not_found");\n    if (source.status === "removed")', 'handler: async (ctx, { sourceId }) => {\n    const { candidateId } = { candidateId: "forged" as any };\n    const source = await ctx.db.get(sourceId);\n    if (!source || source.candidateId !== candidateId) throw new ConvexError("not_found");\n    if (source.status === "removed")'),
    ("convex/candidate/sources.ts", 'if (!source || source.candidateId !== candidateId) throw new ConvexError("not_found");\n    if (source.kind !== "link"', 'if (!source) throw new ConvexError("not_found");\n    if (source.kind !== "link"'),
    ("convex/candidate/sources.ts", 'if (!source || source.candidateId !== candidateId) throw new ConvexError("not_found");\n    if (source.status === "removed")', 'if (!source) throw new ConvexError("not_found");\n    if (source.status === "removed")'),
    ("convex/candidate/sources.ts", 'if (!valid.ok) throw new ConvexError("invalid_url");', 'if (false) throw new ConvexError("invalid_url");'),
    ("convex/candidate/sources.ts", 'rows.filter((row) => row.status !== "removed").length >= MAX_SOURCES_PER_CANDIDATE', 'rows.length >= MAX_SOURCES_PER_CANDIDATE'),
    ("convex/candidate/sources.ts", 'rows.filter((row) => row.status !== "removed").length >= MAX_SOURCES_PER_CANDIDATE', 'rows.filter((row) => row.status !== "removed").length > MAX_SOURCES_PER_CANDIDATE'),
    ("convex/candidate/sources.ts", 'throw new ConvexError("source_limit_reached");', 'void 0;'),
    ("convex/candidate/sources.ts", '!(["ingested", "failed", "unreadable", "stale"] as const)', '!(["ingested", "failed", "stale"] as const)'),
    ("convex/candidate/sources.ts", '!(["ingested", "failed", "unreadable", "stale"] as const)', '!(["ingested", "unreadable", "stale"] as const)'),
    ("convex/candidate/sources.ts", '!(["ingested", "failed", "unreadable", "stale"] as const)', '!(["failed", "unreadable", "stale"] as const)'),
    ("convex/candidate/sources.ts", '!(["ingested", "failed", "unreadable", "stale"] as const)', '!(["ingested", "failed", "unreadable"] as const)'),
    ("convex/candidate/sources.ts", 'source.candidateId !== args.candidateId || source.status !== "pending" || (source.kind !== "link" && source.kind !== "document")', 'source.status !== "pending" || (source.kind !== "link" && source.kind !== "document")'),
    ("convex/candidate/sources.ts", 'source.candidateId !== args.candidateId || source.status !== "pending" || (source.kind !== "link" && source.kind !== "document")', 'source.candidateId !== args.candidateId || (source.kind !== "link" && source.kind !== "document")'),
    ("convex/candidate/sources.ts", 'source.candidateId !== args.candidateId || source.status !== "pending" || (source.kind !== "link" && source.kind !== "document")', 'source.candidateId !== args.candidateId || source.status !== "pending"'),
    ("convex/candidate/sources.ts", 'const status = args.status === "ingested" ? "failed" : args.status;', 'const status = args.status;'),
    ("convex/candidate/sources.ts", '?? "This page could not be read. Try another public HTTPS page." });\n      return status;', '?? "" });\n      return status;'),
    ("convex/candidate/sources.ts", 'if (source.snapshotHash === args.snapshotHash) {', 'if (false) {'),
    ("convex/candidate/sources.ts", 'await ctx.db.patch(args.sourceId, { status: "ingested", failureMessage: undefined });\n      return "ingested";', 'return "ingested";'),
    ("convex/candidate/sources.ts", 'failureMessage: undefined });\n      return "ingested";', 'failureMessage: undefined });\n      await ctx.scheduler.runAfter(0, internal.candidate.propose.proposeForSource, { candidateId: args.candidateId, sourceId: args.sourceId });\n      return "ingested";'),
    ("convex/candidate/sources.ts", 'if (receipt.state === "approved" || receipt.state === "suggested") {\n      const next = invalidateCore({ id: receipt._id, version: receipt.version, state: receipt.state, claim: receipt.claim, viewHash: receipt.viewHash, inputsHash: receipt.inputsHash, validation: receipt.validation });\n      await ctx.db.patch(receipt._id', 'if (receipt.state === "approved") {\n      const next = invalidateCore({ id: receipt._id, version: receipt.version, state: receipt.state, claim: receipt.claim, viewHash: receipt.viewHash, inputsHash: receipt.inputsHash, validation: receipt.validation });\n      await ctx.db.patch(receipt._id'),
    ("convex/candidate/sources.ts", 'for (const excerpt of oldExcerpts) await ctx.db.delete(excerpt._id);', 'void 0;'),
    ("convex/candidate/sources.ts", '.filter(Boolean).slice(0, MAX_EXCERPTS_PER_SOURCE);', '.filter(Boolean);'),
    ("convex/candidate/sources.ts", 'parts[i]!.slice(0, MAX_EXCERPT_CHARS).slice(0, MAX_STORED_CHARS - count)', 'parts[i]!.slice(0, MAX_STORED_CHARS - count)'),
    ("convex/candidate/sources.ts", 'parts[i]!.slice(0, MAX_EXCERPT_CHARS).slice(0, MAX_STORED_CHARS - count)', 'parts[i]!.slice(0, MAX_EXCERPT_CHARS)'),
    ("convex/candidate/sources.ts", 'location: `p${i + 1}`', 'location: `p${i}`'),
    ("convex/candidate/sources.ts", 'if (parts.length === 0) {', 'if (false) {'),
    ("convex/candidate/sources.ts", 'for (const excerpt of excerpts) await ctx.db.delete(excerpt._id);', 'void 0;'),
    ("convex/candidate/sources.ts", 'await ctx.db.patch(sourceId, { status: "removed", failureMessage: undefined });', 'void 0;'),
    ("convex/candidate/sources.ts", 'if (receipt.state === "approved" || receipt.state === "suggested") {\n        const next', 'if (receipt.state === "approved") {\n        const next'),
    ("convex/candidate/sources.ts", 'if (receipt.state === "approved" || receipt.state === "suggested") {\n        const next', 'if (false) {\n        const next'),
    ("convex/candidate/ingestLogic.ts", 'if (!valid.ok) return', 'if (false) return'),
    ("convex/candidate/ingestLogic.ts", 'response.status < 200 || response.status >= 300', 'response.status >= 300'),
    ("convex/candidate/ingestLogic.ts", 'response.status < 200 || response.status >= 300', 'response.status < 200'),
    ("convex/candidate/ingestLogic.ts", 'response.status < 200 || response.status >= 300', 'false'),
    ("convex/candidate/ingestLogic.ts", 'response.status >= 500 ?', 'response.status >= 600 ?'),
    ("convex/candidate/ingestLogic.ts", 'if (type !== "text/html" && type !== "text/plain")', 'if (false)'),
    ("convex/candidate/ingestLogic.ts", 'if (type !== "text/html" && type !== "text/plain")', 'if (type !== "text/html")'),
    ("convex/candidate/ingestLogic.ts", 'if (type !== "text/html" && type !== "text/plain")', 'if (type !== "text/plain")'),
    ("convex/candidate/ingestLogic.ts", '.split(";")[0]!.trim().toLowerCase()', '.split(";")[0]!.trim()'),
    ("convex/candidate/ingestLogic.ts", '.split(";")[0]!.trim().toLowerCase()', '.trim().toLowerCase()'),
    ("convex/candidate/ingestLogic.ts", 'return Array.isArray(value) ? value[0] : value;', 'return value as string | undefined;'),
    ("convex/candidate/ingestLogic.ts", 'key.toLowerCase() === name', 'key === name'),
    ("convex/candidate/ingestLogic.ts", 'if (!text) return { status: "unreadable"', 'if (false) return { status: "unreadable"'),
    ("convex/candidate/ingestLogic.ts", 'if (text.length > MAX_STORED_CHARS)', 'if (false)'),
    ("convex/candidate/receipts.ts", 'if (!row || row.candidateId !== candidateId) throw new ConvexError("not_found");\n    const found = await Promise.all(row.excerptIds', 'if (!row) throw new ConvexError("not_found");\n    const found = await Promise.all(row.excerptIds'),
    ("convex/candidate/receipts.ts", 'e !== null && e.candidateId === candidateId);\n    const recomputed', 'e !== null);\n    const recomputed'),
    ("convex/candidate/receipts.ts", 'current: recomputed === row.viewHash,', 'current: true,'),
    ("convex/candidate/receipts.ts", 'approvedCount: approved.length, limit: MAX_APPROVED_RECEIPTS', 'approvedCount: rows.length, limit: MAX_APPROVED_RECEIPTS'),
    ("convex/candidate/receipts.ts", 'approvedCount: approved.length, limit: MAX_APPROVED_RECEIPTS', 'approvedCount: approved.length, limit: 11'),
    ("convex/candidate/documents.ts", 'if (open.length >= MAX_OPEN_UPLOAD_TICKETS) throw new ConvexError("upload_ticket_limit");', 'if (false) throw new ConvexError("upload_ticket_limit");'),
    ("convex/candidate/documents.ts", 'if (!ticket) throw new ConvexError("upload_ticket_missing");', 'if (false) throw new ConvexError("upload_ticket_missing");'),
    ("convex/candidate/documentLogic.ts", 'if (size === undefined || size > maxBytes) {', 'if (size === undefined) {'),
    ("convex/candidate/documents.ts", 'if (duplicate) throw new ConvexError("storage_id_already_registered");', 'if (false) throw new ConvexError("storage_id_already_registered");'),
    ("convex/candidate/documents.ts", 'return { status: "rejected" as const, reason: "file_too_large" as const };', 'throw new ConvexError("file_too_large");'),
    ("convex/candidate/documentLogic.ts", 'return source !== null && source.candidateId === candidateId && source.kind === "document" && source.status === "pending" && source.fetchGeneration === generation;', 'return source !== null;'),
    ("convex/candidate/documentLogic.ts", 'return tickets.find((ticket) => ticket.consumedAt === undefined && ticket.expiresAt > now);', 'return tickets.find((ticket) => ticket.consumedAt === undefined);'),
    ("convex/candidate/documentLogic.ts", 'return tickets.find((ticket) => ticket.consumedAt === undefined && ticket.expiresAt > now);', 'return tickets.find((ticket) => ticket.expiresAt > now);'),
    ("convex/candidate/documentLogic.ts", 'const leaf = rawLeaf.replace(/[\\u0000-\\u001f\\u007f-\\u009f]/gu, "").replace(/^\\.+/u, "").trim();', 'const leaf = rawLeaf.trim();'),
    ("convex/candidate/sources.ts", 'source.kind !== "link" && source.kind !== "document"', 'source.kind !== "link"'),
    ("convex/candidate/sources.ts", 'await ctx.storage.delete(source.storageId);', 'void 0;'),
    ("convex/candidate/sources.ts", 'return rows.map(({ storageId: _storageId, ...source }) => source);', 'return rows;'),
    ("convex/candidate/documents.ts", 'const { candidateId } = await requireCandidate(ctx);', 'const { candidateId } = { candidateId: "forged" as any };'),
    ("convex/candidate/documents.ts", 'sources.filter((source) => source.status !== "removed").length >= MAX_SOURCES_PER_CANDIDATE', 'sources.length >= MAX_SOURCES_PER_CANDIDATE'),
    ("convex/candidate/documents.ts", 'sources.filter((source) => source.createdAt > now - 86_400_000).length >= MAX_NEW_SOURCES_PER_DAY', 'false'),
    ("convex/candidate/documents.ts", 'contentHash: metadata.sha256, byteSize: metadata.size, originalName: name', 'contentHash: metadata.sha256, byteSize: metadata.size, originalName: fileName'),
    ("convex/candidate/documentLogic.ts", '  await consume(ticket);', '  void ticket;'),
    ("convex/candidate/ingestLogic.ts", 'if (text.length > MAX_STORED_CHARS)', 'if (text.length >= MAX_STORED_CHARS)'),
    ("convex/candidate/ingestLogic.ts", 'maxBytes: MAX_SOURCE_BYTES, timeoutMs: FETCH_TIMEOUT_MS, maxRedirects: MAX_REDIRECTS', 'maxBytes: 5_242_880, timeoutMs: FETCH_TIMEOUT_MS, maxRedirects: MAX_REDIRECTS'),
    ("convex/candidate/ingestLogic.ts", 'maxBytes: MAX_SOURCE_BYTES, timeoutMs: FETCH_TIMEOUT_MS, maxRedirects: MAX_REDIRECTS', 'maxBytes: MAX_SOURCE_BYTES, timeoutMs: 60_000, maxRedirects: MAX_REDIRECTS'),
    ("convex/candidate/ingestLogic.ts", 'maxBytes: MAX_SOURCE_BYTES, timeoutMs: FETCH_TIMEOUT_MS, maxRedirects: MAX_REDIRECTS', 'maxBytes: MAX_SOURCE_BYTES, timeoutMs: FETCH_TIMEOUT_MS, maxRedirects: 10'),
    ("convex/candidate/ingestLogic.ts", 'return { status: "failed", message: FAILURE_MESSAGES[code] ?? FAILURE_MESSAGES.request_failed! };', 'return { status: "failed", message: String(error) };'),
    ("convex/candidate/ingestLogic.ts", 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "object", "template"]);', 'const RAW_TEXT_ELEMENTS = new Set(["style", "noscript", "svg", "iframe", "object", "template"]);'),
    ("convex/candidate/ingestLogic.ts", 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "object", "template"]);', 'const RAW_TEXT_ELEMENTS = new Set(["script", "noscript", "svg", "iframe", "object", "template"]);'),
    ("convex/candidate/ingestLogic.ts", 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "object", "template"]);', 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "svg", "iframe", "object", "template"]);'),
    ("convex/candidate/ingestLogic.ts", 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "object", "template"]);', 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "iframe", "object", "template"]);'),
    ("convex/candidate/ingestLogic.ts", 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "object", "template"]);', 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "object", "template"]);'),
    ("convex/candidate/ingestLogic.ts", 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "object", "template"]);', 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "template"]);'),
    ("convex/candidate/ingestLogic.ts", 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "object", "template"]);', 'const RAW_TEXT_ELEMENTS = new Set(["script", "style", "noscript", "svg", "iframe", "object"]);'),
    ("convex/candidate/ingestLogic.ts", '"br", "p", "div", "li",', '"br", "div", "li",'),
    ("convex/candidate/ingestLogic.ts", '"br", "p", "div", "li",', '"p", "div", "li",'),
    ("convex/candidate/ingestLogic.ts", '"br", "p", "div", "li",', '"br", "p", "li",'),
    ("convex/candidate/ingestLogic.ts", '"br", "p", "div", "li",', '"br", "p", "div",'),
    ("convex/candidate/ingestLogic.ts", '"h1", "h2", "h3", "h4", "h5", "h6",', '"h1", "h3", "h4", "h5", "h6",'),
    ("convex/candidate/ingestLogic.ts", 'const CELL_ELEMENTS = new Set(["td", "th"]);', 'const CELL_ELEMENTS = new Set(["th"]);'),
    ("convex/candidate/ingestLogic.ts", 'const CELL_ELEMENTS = new Set(["td", "th"]);', 'const CELL_ELEMENTS = new Set(["td"]);'),
    ("convex/candidate/ingestLogic.ts", 'if (name) return NAMED_ENTITIES[name.toLowerCase()]!;', 'if (name) return "";'),
    ("convex/candidate/ingestLogic.ts", 'nbsp: " ", amp: "&", lt: "<", gt: ">", quot: \'"\', apos: "\'"', 'nbsp: " ", amp: "&", lt: ">", gt: "<", quot: \'"\', apos: "\'"'),
    ("convex/candidate/ingestLogic.ts", 'const unusable = codePoint < 32 ||', 'const unusable = false ||'),
    ("convex/candidate/ingestLogic.ts", '(codePoint >= 0xd800 && codePoint <= 0xdfff) ||', 'false ||'),
    ("convex/candidate/ingestLogic.ts", 'codePoint > 0x10ffff', 'false'),
    ("convex/candidate/ingestLogic.ts", '(codePoint >= 0x7f && codePoint < 0xa0) ||', 'false ||'),
    ("convex/candidate/ingestLogic.ts", 'else if (c === \'"\' || c === "\'") quote = c;', ''),
    ("convex/candidate/ingestLogic.ts", 'if (!isTagStart(html.charCodeAt(lt + 1))) { chunks.push("<"); pos = lt + 1; continue; }', 'if (!isTagStart(html.charCodeAt(lt + 1))) { pos = lt + 1; continue; }'),
    ("convex/candidate/ingestLogic.ts", '(code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 47 || code === 33 || code === 63', '(code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 47 || code === 63'),
    ("convex/candidate/ingestLogic.ts", '(code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 47 || code === 33 || code === 63', '(code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 33 || code === 63'),
    ("convex/candidate/ingestLogic.ts", 'const end = html.indexOf("-->", lt + 4);\n      if (end === -1) break;', 'const end = html.indexOf("-->", lt + 4);\n      if (end === -1) { chunks.push(html.slice(lt)); break; }'),
    ("convex/candidate/ingestLogic.ts", 'const end = findTagEnd(html, lt + 1);\n    if (end === -1) break;', 'const end = findTagEnd(html, lt + 1);\n    if (end === -1) { chunks.push(html.slice(lt)); break; }'),
    ("convex/candidate/ingestLogic.ts", 'if (closeEnd === -1) break;', 'if (closeEnd === -1) { pos = html.length; chunks.push(html.slice(end + 1)); break; }'),
    ("convex/candidate/ingestLogic.ts", 'if (html[end - 1] !== "/") {', 'if (true) {'),
    ("convex/candidate/ingestLogic.ts", 'if (!match) continue;', 'if (!match) { chunks.push(html.slice(lt, end + 1)); continue; }'),
    ("convex/candidate/ingestLogic.ts", 'const lower = asciiLower(html);', 'const lower = html;'),
    ("convex/candidate/ingestLogic.ts", '.replace(/[ \\t\\r]+/gu, " ")', '.replace(/[\\t\\r]+/gu, " ")'),
    ("convex/candidate/ingestLogic.ts", '.replace(/\\n{3,}/gu, "\\n\\n")', '.replace(/\\n{4,}/gu, "\\n\\n")'),
    ("convex/candidate/ingestLogic.ts", '.replace(/ *\\n */gu, "\\n")', '.replace(/\\n */gu, "\\n")'),
    ("convex/candidate/ingestLogic.ts", '.trim();\n}\n\nfunction header', '.replace(/^\\n+/u, "");\n}\n\nfunction header'),
    ("convex/candidate/sourceLimits.ts", 'export const MAX_SOURCES_PER_CANDIDATE = 50;', 'export const MAX_SOURCES_PER_CANDIDATE = 51;'),
    ("convex/candidate/sourceLimits.ts", 'export const MAX_EXCERPTS_PER_SOURCE = 200;', 'export const MAX_EXCERPTS_PER_SOURCE = 201;'),
    ("convex/candidate/sourceLimits.ts", 'export const MAX_EXCERPT_CHARS = 8_000;', 'export const MAX_EXCERPT_CHARS = 8_001;'),
    ("convex/candidate/sourceLimits.ts", 'export const MAX_STORED_CHARS = 500_000;', 'export const MAX_STORED_CHARS = 500_001;'),
    ("convex/candidate/sourceLimits.ts", 'export const MAX_SOURCE_BYTES = 1_048_576;', 'export const MAX_SOURCE_BYTES = 1_048_577;'),
    ("convex/candidate/sourceLimits.ts", 'export const FETCH_TIMEOUT_MS = 10_000;', 'export const FETCH_TIMEOUT_MS = 10_001;'),
    ("convex/candidate/sourceLimits.ts", 'export const MAX_REDIRECTS = 3;', 'export const MAX_REDIRECTS = 4;'),
    ("convex/candidate/sourceLimits.ts", 'export const REFRESH_COOLDOWN_MS = 60_000;', 'export const REFRESH_COOLDOWN_MS = 60_001;'),
    ("convex/candidate/sourceLimits.ts", 'export const PENDING_TIMEOUT_MS = 300_000;', 'export const PENDING_TIMEOUT_MS = 300_001;'),
    ("convex/candidate/sourceLimits.ts", 'export const MAX_NEW_SOURCES_PER_DAY = 100;', 'export const MAX_NEW_SOURCES_PER_DAY = 101;'),
    # C2a (round 2): fetch generations, refresh cooldown, stuck-pending recovery, daily creation limit, closing-tag boundary
    ("convex/candidate/sources.ts", 'source.kind !== "link" || !source.url)', '!source.url)'),
    ("convex/candidate/sources.ts", 'await ctx.db.patch(sourceId, { status: "pending", failureMessage: undefined, fetchGeneration: generation, fetchRequestedAt: now });', 'await ctx.db.patch(sourceId, { failureMessage: undefined, fetchGeneration: generation, fetchRequestedAt: now });'),
    ("convex/candidate/sources.ts", 'await ctx.db.patch(sourceId, { status: "pending", failureMessage: undefined, fetchGeneration: generation, fetchRequestedAt: now });', 'await ctx.db.patch(sourceId, { status: "pending", fetchGeneration: generation, fetchRequestedAt: now });'),
    ("convex/candidate/sources.ts", 'await ctx.db.patch(sourceId, { status: "pending", failureMessage: undefined, fetchGeneration: generation, fetchRequestedAt: now });', 'await ctx.db.patch(sourceId, { status: "pending", failureMessage: undefined, fetchRequestedAt: now });'),
    ("convex/candidate/sources.ts", 'await ctx.db.patch(sourceId, { status: "pending", failureMessage: undefined, fetchGeneration: generation, fetchRequestedAt: now });', 'await ctx.db.patch(sourceId, { status: "pending", failureMessage: undefined, fetchGeneration: generation });'),
    ("convex/candidate/sources.ts", 'if (source.fetchGeneration === undefined || source.fetchGeneration !== args.generation) return "discarded";', ''),
    ("convex/candidate/sources.ts", 'source.fetchGeneration !== args.generation) return "discarded";', 'source.fetchGeneration < args.generation) return "discarded";'),
    ("convex/candidate/sources.ts", 'if (now - requestedAt < PENDING_TIMEOUT_MS) throw new ConvexError("invalid_state");', 'if (false) throw new ConvexError("invalid_state");'),
    ("convex/candidate/sources.ts", '} else if (now - requestedAt < REFRESH_COOLDOWN_MS) {', '} else if (false) {'),
    ("convex/candidate/sources.ts", 'const requestedAt = source.fetchRequestedAt ?? 0;', 'const requestedAt = source.fetchRequestedAt ?? now;'),
    ("convex/candidate/sources.ts", 'const generation = (source.fetchGeneration ?? 0) + 1;', 'const generation = (source.fetchGeneration ?? 0) + 0;'),
    ("convex/candidate/sources.ts", 'const generation = (source.fetchGeneration ?? 0) + 1;', 'const generation = (source.fetchGeneration ?? 0) + 2;'),
    ("convex/candidate/sources.ts", 'rows.filter((row) => row.createdAt > now - 86_400_000).length >= MAX_NEW_SOURCES_PER_DAY', 'false'),
    ("convex/candidate/sources.ts", 'rows.filter((row) => row.createdAt > now - 86_400_000).length >= MAX_NEW_SOURCES_PER_DAY', 'rows.filter((row) => row.createdAt > now - 86_400_000).length > MAX_NEW_SOURCES_PER_DAY'),
    ("convex/candidate/sources.ts", 'rows.filter((row) => row.createdAt > now - 86_400_000).length >= MAX_NEW_SOURCES_PER_DAY', 'rows.filter((row) => row.createdAt > now - 3_600_000).length >= MAX_NEW_SOURCES_PER_DAY'),
    ("convex/candidate/sources.ts", 'rows.filter((row) => row.createdAt > now - 86_400_000).length >= MAX_NEW_SOURCES_PER_DAY', 'rows.filter((row) => row.createdAt > now - 172_800_000).length >= MAX_NEW_SOURCES_PER_DAY'),
    ("convex/candidate/sources.ts", 'rows.filter((row) => row.createdAt > now - 86_400_000).length >= MAX_NEW_SOURCES_PER_DAY', 'rows.length >= MAX_NEW_SOURCES_PER_DAY'),
    ("convex/candidate/sources.ts", 'throw new ConvexError("source_rate_limited");', 'void 0;'),
    ("convex/candidate/sources.ts", 'url: valid.url, fetchGeneration: 1, fetchRequestedAt: now, createdAt: now', 'url: valid.url, fetchRequestedAt: now, createdAt: now'),
    ("convex/candidate/sources.ts", 'url: valid.url, fetchGeneration: 1, fetchRequestedAt: now, createdAt: now', 'url: valid.url, fetchGeneration: 1, createdAt: now'),
    ("convex/candidate/ingestLogic.ts", 'next === 62 || next === 47', 'next === 47'),
    ("convex/candidate/ingestLogic.ts", 'next === 62 || next === 47 || next === 32', 'next === 62 || next === 32'),
    ("convex/candidate/ingestLogic.ts", 'next === 47 || next === 32 || (next >= 9 && next <= 13)', 'next === 47 || (next >= 9 && next <= 13)'),
    ("convex/candidate/ingestLogic.ts", 'next === 32 || (next >= 9 && next <= 13)', 'next === 32'),
    ("convex/candidate/ingestLogic.ts", 'at = lower.indexOf(needle, at + needle.length);\n  }', 'return at;\n  }'),
    ("convex/candidate/ingestLogic.ts", 'const close = findClosingTag(lower, name, pos);', 'const close = lower.indexOf(`</${name}`, pos);'),
    # logs
    ("convex/authz/logs.ts", "seq: (last?.seq ?? 0) + 1,\n    at: Date.now(),\n    actorId", "seq: (last?.seq ?? 0) + 2,\n    at: Date.now(),\n    actorId"),
    ("convex/authz/logs.ts", 'const prevHash = last?.hash ?? GENESIS_HASH;\n  await ctx.db.insert("auditLog"', 'const prevHash = GENESIS_HASH;\n  await ctx.db.insert("auditLog"'),
    ("convex/authz/logs.ts", 'const prevHash = last?.hash ?? GENESIS_HASH;\n  await ctx.db.insert("accessLog"', 'const prevHash = GENESIS_HASH;\n  await ctx.db.insert("accessLog"'),
    ("convex/authz/logs.ts", "if (recomputed !== row.hash) return { ok: false, brokenAtSeq: row.seq };", ""),
    ("convex/authz/logs.ts", "return { ok: true, length: rows.length };", "return { ok: true, length: 0 };"),
    ("convex/authz/logs.ts", "value.length === 0 || value.length > MAX_FIELD || CONTROL.test(value)", "value.length === 0 || CONTROL.test(value)"),
    ("convex/authz/logs.ts", "value.length === 0 || value.length > MAX_FIELD || CONTROL.test(value)", "value.length === 0 || value.length > MAX_FIELD"),
    ("convex/authz/logs.ts", "f.seq, f.at, f.candidateId, f.actorId, f.companyId, f.jobId, f.kind, prevHash", "f.seq, f.at, f.actorId, f.companyId, f.jobId, f.kind, prevHash"),
    ("convex/authz/logs.ts", "f.seq, f.at, f.candidateId, f.actorId, f.companyId, f.jobId, f.kind, prevHash", "f.seq, f.at, f.candidateId, f.actorId, f.companyId, f.jobId, prevHash"),
    ("convex/authz/logs.ts", 'JSON.stringify(["audit", f.seq, f.at, f.actorId, f.action, f.targetKind, f.targetId, f.reason, prevHash])', 'JSON.stringify(["audit", f.seq, f.at, f.actorId, f.targetKind, f.targetId, f.reason, prevHash])'),
    ("convex/authz/logs.ts", 'JSON.stringify(["audit", f.seq, f.at, f.actorId, f.action, f.targetKind, f.targetId, f.reason, prevHash])', 'JSON.stringify(["audit", f.seq, f.at, f.actorId, f.action, f.targetKind, f.targetId, prevHash])'),
    # C4: consent gate, name blocks, the candidate's own account, access log, blocks and export
    ("convex/authz/index.ts", '  if (!readyForEmployers({ consent: settings?.consent, rightsAttestedAt: settings?.rightsAttestedAt })) return "consent_not_in_force";\n', ""),
    ("convex/authz/index.ts", 'if (nameBlock) return "candidate_blocks_company";', ""),
    ("convex/authz/index.ts", 'const nameKey = company ? companyNameKey(company.name) : "";', 'const nameKey = company ? company.name : "";'),
    ("convex/authz/index.ts", '.eq("candidateId", scope.candidateId).eq("nameKey", nameKey))', '.eq("candidateId", scope.candidateId))'),
    ("convex/authz/candidate.ts", "return { candidateId: decision.capability.actor.userId, capability: decision.capability };", "return { candidateId: decision.capability.actor.userId, capability: { ...decision.capability, candidateId: undefined } as unknown as Capability<\"candidate.self\"> };"),
    ("convex/authz/candidateAccount.ts", "    onboarded: profile !== null && rightsAttestedAt !== null,", "    onboarded: rightsAttestedAt !== null,"),
    ("convex/authz/candidateAccount.ts", "visibleToEmployers: !!settings && settings.visible && !settings.deleted && readyForEmployers({ consent, rightsAttestedAt }),", "visibleToEmployers: !!settings && settings.visible && !settings.deleted,"),
    ("convex/authz/candidateAccount.ts", "  const problem = profileProblem(input);\n  if (problem) throw new ConvexError(problem);\n  const fields", "  const fields"),
    ("convex/authz/candidateAccount.ts", "const fields = { name: visibleText(input.name),", "const fields = { name: input.name,"),
    ("convex/authz/candidateAccount.ts", '  if (input.version !== CONSENT_VERSION) throw new ConvexError("consent_version_changed");\n', ""),
    ("convex/authz/candidateAccount.ts", "[point, input.points[point] === true]", "[point, true]"),
    ("convex/authz/candidateAccount.ts", '  await ctx.db.insert("consentHistory", { candidateId, kind: "consent", version: CONSENT_VERSION, points, at });\n', ""),
    ("convex/authz/candidateAccount.ts", "return { consentInForce: consentInForce({ version: CONSENT_VERSION, acceptedAt: at, points }) };", "return { consentInForce: true };"),
    ("convex/authz/candidateAccount.ts", 'if (!(await profileRow(ctx, candidateId)) || !consentInForce(settings.consent)) throw new ConvexError("onboarding_incomplete");', 'if (!consentInForce(settings.consent)) throw new ConvexError("onboarding_incomplete");'),
    ("convex/authz/candidateAccount.ts", 'if (!(await profileRow(ctx, candidateId)) || !consentInForce(settings.consent)) throw new ConvexError("onboarding_incomplete");', 'if (!(await profileRow(ctx, candidateId))) throw new ConvexError("onboarding_incomplete");'),
    ("convex/authz/candidateAccount.ts", "const rows = await accessEntriesFor(ctx, candidateId);", "const rows = await accessEntriesFor(ctx, capability.actor.userId === candidateId ? (undefined as unknown as Id<\"users\">) : candidateId);"),
    ("convex/authz/candidateAccount.ts", "out.push({ id: row._id, at: row.at,", "out.push({ id: row._id, seq: row.seq, at: row.at,"),
    ("convex/authz/candidateAccount.ts", "blocked: blockedBy !== null, blockedBy,", "blocked: false, blockedBy,"),
    ("convex/authz/candidateAccount.ts", ': key && blockedKeys.has(key) ? "name" : null;', ": null;"),
    ("convex/authz/candidateAccount.ts", 'const blockedBy = row.companyId && blockedIds.has(row.companyId) ? "company" :', 'const blockedBy ='),
    ("convex/authz/candidateAccount.ts", '  if (count >= MAX_NAME_BLOCKS) throw new ConvexError("name_block_limit");\n', ""),
    ("convex/authz/candidateAccount.ts", 'if (grant.candidateId === candidateId) await ctx.db.patch(grant._id, { status: "revoked" });', 'await ctx.db.patch(grant._id, { status: "revoked" });'),
    ("convex/authz/candidateAccount.ts", "  const seen = (await accessEntriesFor(ctx, candidateId)).some((row) => row.companyId === companyId);\n  if (!seen) throw new ConvexError(\"not_found\");\n", ""),
    ("convex/authz/candidateAccount.ts", "  if (!existing) await ctx.db.insert(\"blocks\", { candidateId, companyId, createdAt: Date.now() });\n  await revokeGrants(ctx, companyId, candidateId);", "  if (!existing) await ctx.db.insert(\"blocks\", { candidateId, companyId, createdAt: Date.now() });"),
    ("convex/authz/candidateAccount.ts", "  for (const row of rows) await ctx.db.delete(row._id);\n}\n\n/**\n * Block by typed name.", "}\n\n/**\n * Block by typed name."),
    ("convex/authz/candidateAccount.ts", '  const problem = companyNameProblem(name);\n  if (problem) throw new ConvexError(problem);\n', ""),
    ("convex/authz/candidateAccount.ts", '  if (existing) return { status: "already_blocked" };\n', ""),
    ("convex/authz/candidateAccount.ts", "  await ctx.db.insert(\"nameBlocks\", { candidateId, name: visibleText(name), nameKey, createdAt: Date.now() });\n", ""),
    ("convex/authz/candidateAccount.ts", "  await ctx.scheduler.runAfter(0, internal.authz.candidateAccount.applyNameBlock, { candidateId, nameKey });\n", ""),
    ("convex/authz/candidateAccount.ts", '.withIndex("by_name_key", (q) => q.eq("nameKey", nameKey)).collect()) {', '.collect()) {'),
    ("convex/authz/candidateAccount.ts", '.withIndex("by_user", (q) => q.eq("userId", candidateId)).collect()).map(', '.collect()).map('),
    ("convex/authz/candidateAccount.ts", '.withIndex("by_pair", (q) => q.eq("candidateId", candidateId)).collect()) {', '.collect()) {'),
    ("convex/authz/candidateAccount.ts", "  for (const row of rows) await ctx.db.delete(row._id);\n}\n\n/** Internal", "}\n\n/** Internal"),
    ("convex/authz/logs.ts", 'return ctx.db.query("accessLog").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).order("desc").collect();', 'return ctx.db.query("accessLog").withIndex("by_seq").order("desc").collect();'),
    # Requests (moved to convex/authz/candidateAccount.ts with Z2: candidateRequests is protected).
    ("convex/authz/candidateAccount.ts", "  const problem = requestProblem(input.detail);\n  if (problem) throw new ConvexError(problem);\n", ""),
    ("convex/authz/candidateAccount.ts", '  if (open.length >= MAX_OPEN_REQUESTS) throw new ConvexError("request_limit");\n', ""),
    ("convex/authz/candidateAccount.ts", 'if (!receipt || receipt.candidateId !== candidateId) throw new ConvexError("not_found");', 'if (!receipt) throw new ConvexError("not_found");'),
    ("convex/authz/candidateAccount.ts", "detail: visibleText(input.detail),", "detail: input.detail,"),
    ("convex/authz/candidateAccount.ts", 'const rows = await ctx.db.query("candidateRequests").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).order("desc").collect();', 'const rows = await ctx.db.query("candidateRequests").order("desc").collect();'),
    ("convex/authz/candidateAccount.ts", "    requests: await requestRows(ctx, candidateId),\n", ""),
    # Z2 guards on every candidate.self writer.
    ("convex/authz/candidateAccount.ts", 'requireActor(requireCapability(capability, "candidate.self", {})).userId', 'capability.actor.userId'),
    ("convex/authz/candidateAccount.ts", 'requireActor(requireCapability(capability, "candidate.self", {})).userId', 'requireActor(capability).userId'),
    ("convex/authz/candidateAccount.ts", 'requireActor(requireCapability(capability, "candidate.self", {})).userId', 'requireCapability(capability, "candidate.self", {}).actor.userId'),
    # Notification choices (self.notifications, convex/authz/notificationPrefs.ts).
    ("convex/authz/notificationPrefs.ts", "  return (await readSavedNotificationPrefs(ctx, capability)) ?? DEFAULT_NOTIFICATION_PREFS;", "  return DEFAULT_NOTIFICATION_PREFS;"),
    ("convex/authz/notificationPrefs.ts", "  if (row) await ctx.db.patch(row._id, { prefs, updatedAt: Date.now() });\n  else await", "  await"),
    ("convex/authz/notificationPrefs.ts", '  const checked = requireCapability(capability, "self.notifications", {});\n  requireActor(checked);\n', "  const checked = capability;\n"),
    ("convex/authz/notificationPrefs.ts", "  requireActor(checked);\n", ""),
    ("convex/authz/notificationPrefs.ts", "  return onlyOwnRows(capability, rows)[0] ?? null;", "  return rows[0] ?? null;"),
    ("convex/candidate/exportData.ts", '(await ctx.db.query("sources").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect())', '(await ctx.db.query("sources").collect())'),
    ("convex/candidate/exportData.ts", '(await ctx.db.query("excerpts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect())', '(await ctx.db.query("excerpts").collect())'),
    ("convex/candidate/exportData.ts", '(await ctx.db.query("receipts").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect())', '(await ctx.db.query("receipts").collect())'),
    ("convex/candidate/exportData.ts", '(await ctx.db.query("uploadTickets").withIndex("by_candidate", (q) => q.eq("candidateId", candidateId)).collect())', '(await ctx.db.query("uploadTickets").collect())'),
    ("convex/candidate/exportData.ts", "    const notifications = await readSavedNotificationPrefs(ctx, await requireSelfNotifications(ctx));", "    const notifications = null;"),
]

# Pure document parser package mutations. Run from packages/documents with its own Vitest suite.
MD = [
    ("src/index.ts", 'bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d', 'false'),
    ("src/index.ts", 'bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04', 'false'),
    ("src/index.ts", 'if (text.includes("\\0")) return "unsupported";', 'if (false) return "unsupported";'),
    ("src/index.ts", 'if (bytes.byteLength > limits.maxBytes) return { ok: false, code: "too_large" };', 'if (false) return { ok: false, code: "too_large" };'),
    ("src/index.ts", 'if (code === 13) { clean += "\\n"; if (text.charCodeAt(i + 1) === 10) i++; }', 'if (code === 13) { clean += "\\r"; if (text.charCodeAt(i + 1) === 10) i++; }'),
    ("src/index.ts", 'else if (code === 9 || code === 10 || code >= 32 && code !== 127 && !(code >= 0x80 && code <= 0x9f)) clean += text[i];', 'else clean += text[i];'),
    ("src/index.ts", 'if (clean.length > limits.maxCharacters) return { ok: false, code: "too_large" };', 'if (false) return { ok: false, code: "too_large" };'),
    ("src/index.ts", 'if (!clean) return { ok: false, code: "empty" };', 'if (false) return { ok: false, code: "empty" };'),
]


def run_tests(cmd=None, cwd=None):
    """Run Vitest with a structured report. Returns (exit code, parsed report); (None, None) on timeout/no report."""
    fd, out = tempfile.mkstemp(suffix=".json")
    os.close(fd)
    try:
        proc = subprocess.run(
            (cmd or ["npx", "vitest", "run"]) + ["--reporter=json", f"--outputFile={out}"],
            capture_output=True, text=True, timeout=180, cwd=cwd,
        )
        return proc.returncode, json.loads(pathlib.Path(out).read_text())
    except (subprocess.TimeoutExpired, ValueError, OSError):
        return None, None
    finally:
        pathlib.Path(out).unlink(missing_ok=True)


def sweep(name, mutations, resolve, cmd=None, cwd=None):
    """Run one sweep. Returns the list of survivors (empty means every mutation was killed)."""
    rc, report = run_tests(cmd, cwd)
    if not baseline_ok(rc, report):
        print(f"BASELINE FAILED ({name}): the unmodified suite does not pass; refusing to run the sweep.")
        return [(0, name, "baseline-failed")]
    print(f"baseline ok ({name}): unmodified suite passes")
    survivors = []
    for i, (mod, old, new) in enumerate(mutations, 1):
        path = resolve(mod)
        original = path.read_text()
        if old not in original:
            print(f"{i:3} PATTERN NOT FOUND {mod}: {old[:60]!r}")
            survivors.append((i, mod, "pattern-not-found"))
            continue
        path.write_text(original.replace(old, new, 1))
        try:
            verdict = classify(run_tests(cmd, cwd)[1])
        finally:
            path.write_text(original)
        label = {"killed": "killed   ", "survived": "SURVIVED ", "errored": "ERRORED  "}[verdict]
        print(f"{i:3} {label} {mod}: {old[:60]!r}")
        if verdict != "killed":
            survivors.append((i, mod, verdict))
    return survivors


def main():
    selftest()
    if "--areas" in sys.argv:
        parts = sys.argv[sys.argv.index("--areas") + 1 :][:1]
        parts = parts[0].split(",") if parts else [""]
        areas = set(parts)
        unknown = areas - {"core", "authz", "candidate", "documents"}
        if unknown or len(parts) != len(areas):
            print(f"invalid --areas {','.join(parts)!r}: use a comma list of core, authz, candidate, documents, with no empty or repeated entries")
            return 1
        survivors = []
        if "core" in areas:
            survivors += sweep("core", M, lambda mod: pathlib.Path(f"src/{mod}.ts"))
        # The identity adapter is part of the authorization surface: its sweep runs with authz.
        convex = [e for e in MC if (("authz" in areas and e[0].startswith(("convex/authz/", "convex/identity/"))) or ("candidate" in areas and e[0].startswith("convex/candidate/")))]
        if convex:
            survivors += sweep("convex " + "+".join(sorted(areas & {"authz", "candidate"})), convex, lambda mod: CONVEX_ROOT / mod, CONVEX_CMD, CONVEX_ROOT)
        if "documents" in areas:
            survivors += sweep("documents parser", MD, lambda mod: CONVEX_ROOT / "packages/documents" / mod, ["npx", "vitest", "run", "test/parser.test.ts"], CONVEX_ROOT / "packages/documents")
        print("\nSURVIVORS:", survivors if survivors else "none")
        return 1 if survivors else 0
    if "--t1" in sys.argv:
        selected = [entry for entry in MC if entry[0] in {"convex/candidate/validation.ts", "convex/candidate/propose.ts", "convex/candidate/proposeLogic.ts"}]
        survivors = sweep("convex T1 validation", selected, lambda mod: CONVEX_ROOT / mod, CONVEX_CMD, CONVEX_ROOT)
        print("\nT1 SURVIVORS:", survivors if survivors else "none")
        return 1 if survivors else 0
    if "--c3" in sys.argv:
        selected = [entry for entry in MC if entry[0] == "convex/candidate/receipts.ts"]
        survivors = sweep("convex C3 receipts", selected, lambda mod: CONVEX_ROOT / mod, CONVEX_CMD, CONVEX_ROOT)
        print("\nC3 SURVIVORS:", survivors if survivors else "none")
        return 1 if survivors else 0
    if "--c2b" in sys.argv or "--c2a" in sys.argv:
        selected = [entry for entry in MC if entry[0] in {"convex/candidate/sources.ts", "convex/candidate/ingest.ts", "convex/candidate/ingestLogic.ts", "convex/candidate/sourceLimits.ts", "convex/candidate/documents.ts", "convex/candidate/documentLogic.ts", "convex/candidate/documentLimits.ts"}]
        survivors = sweep("convex C2b", selected, lambda mod: CONVEX_ROOT / mod, CONVEX_CMD, CONVEX_ROOT)
        print("\nC2B SURVIVORS:", survivors if survivors else "none")
        return 1 if survivors else 0
    if "--documents" in sys.argv:
        selected_docs = MD
        survivors = sweep("documents parser", selected_docs, lambda mod: CONVEX_ROOT / "packages/documents" / mod, ["npx", "vitest", "run", "test/parser.test.ts"], CONVEX_ROOT / "packages/documents")
        print("\nDOCUMENT SURVIVORS:", survivors if survivors else "none")
        return 1 if survivors else 0
    survivors = sweep("core", M, lambda mod: pathlib.Path(f"src/{mod}.ts"))
    survivors += sweep("convex authz", MC, lambda mod: CONVEX_ROOT / mod, CONVEX_CMD, CONVEX_ROOT)
    print("\nSURVIVORS:", survivors if survivors else "none")
    return 1 if survivors else 0


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        selftest()
        sys.exit(0)
    sys.exit(main())
