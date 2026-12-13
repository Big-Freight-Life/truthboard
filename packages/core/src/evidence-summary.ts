/**
 * Defence in depth for the AI-written evidence summary (spec 7.6). The primary controls are that the model
 * only ever sees approved, redacted evidence and that a person can open every cited receipt. This
 * deterministic backstop drops any line that is untraceable, recommends or judges the person, touches a
 * protected characteristic, or contains a term the candidate had hidden. It is a heuristic: it cannot
 * prove a line is acceptable, only reject lines that are clearly not.
 */

export type SummarySection = "shows" | "does_not_show";

export interface SummaryLine {
  text: string;
  /** Ids of approved receipts this line rests on. */
  citations: readonly string[];
  /** Which part of the summary the line belongs to. Counter-evidence is measured only in "does_not_show". */
  section: SummarySection;
}

export type DropReason =
  | "empty"
  | "invalid_section"
  | "no_citation"
  | "unknown_citation"
  | "hidden_term"
  | "recommendation_language"
  | "protected_trait_language";

export interface VetContext {
  approvedReceiptIds: readonly string[];
  /** Terms the redaction step hid (names, employers, channel names). Must be non-empty strings. */
  hiddenTerms: readonly string[];
  /**
   * Approved receipts that weaken or contradict a score. A summary in which no kept "does_not_show" line
   * still cites one of them is incomplete and must not be shown as is (spec 4b, 7.6).
   */
  counterEvidenceReceiptIds?: readonly string[];
}

export interface VetResult {
  kept: SummaryLine[];
  dropped: { line: SummaryLine; reason: DropReason }[];
  /** False when a required counter-evidence receipt is no longer cited by any kept "does_not_show" line. */
  complete: boolean;
  /** The required counter-evidence receipts no kept line cites. The caller regenerates or withholds. */
  uncoveredCounterEvidence: string[];
}

// Every Unicode default-ignorable code point (soft hyphen, joiners, variation selectors, invisible operators, tag
// characters, ...) renders as nothing, so a hidden name split by one must still match.
const INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;

/**
 * Canonical form for matching, applied identically to hidden terms and to summary text: decompose (NFKD), drop
 * default-ignorable characters and then combining marks (so an invisible character between a letter and its accent
 * cannot defeat matching, and accents never decide a match), lower-case, collapse whitespace.
 */
function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(INVISIBLE, "")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

const RECOMMENDATION: readonly RegExp[] = [
  /\brecommend(?:s|ed|ing|ation|ations)?\b/u,
  /\b(?:hire|hires|hired|hiring)\b/u,
  /\breject(?:s|ed|ing|ion|ions)?\b/u,
  /\b(?:un)?qualified\b/u,
  /\b(?:best|top|strong|weak|ideal|perfect|poor|good|bad|great)\s+(?:candidate|fit|match|hire|applicant)\b/u,
  /\bworth\s+(?:your|the|a)\s+time\b/u,
  /\bshort-?list(?:s|ed|ing)?\b/u,
  /\b(?:fit|fits)\b/u,
  /\b(?:un)?suitab(?:le|ility)\b/u,
  // Ranking a person: rank words next to person words in either order, plus "first among all applicants".
  /\b(?:candidates?|applicants?|person|people|individuals?|he|she|they)\b[^.]{0,40}\b(?:rank|ranks|ranked|ranking)\b/u,
  /\b(?:rank|ranks|ranked|ranking)\b[^.]{0,40}\b(?:candidates?|applicants?|person|people|individuals?)\b/u,
  /\b(?:top|highest|lowest|bottom|best|worst)[- ]?(?:ranked|rated|scored|scoring)\b/u,
  /\b(?:first|second|third|last|top|best)\s+(?:among|of)\s+(?:all\s+)?(?:the\s+)?(?:candidates|applicants|people)\b/u,
  /\bshould\s+(?:be\s+)?(?:contact|contacted|interview|interviewed|hire|hired|advance|advanced|pass|passed)\b/u,
];

const PROTECTED: readonly RegExp[] = [
  /\b(?:gender|sex|sexual|orientation|transgender|male|female|woman|women)\b/u,
  /\b(?:race|racial|ethnic|ethnicity|nationality|citizenship|immigrant|immigration)\b/u,
  /\bnational origin\b/u,
  /\b(?:religion|religious|disabled|disability|pregnant|pregnancy|married|marital|veteran)\b/u,
  /\b(?:age|aged|young|younger|youth|elderly)\b/u,
  /\b(?:gay|lesbian|bisexual|homosexual|heterosexual|queer|nonbinary|non-binary)\b/u,
  /\b(?:christian|muslim|jewish|hindu|buddhist|sikh|atheist|catholic|islamic)\b/u,
  /\b(?:handicapped|deaf|blind|wheelchair|autistic|autism|adhd|dyslexia|dyslexic)\b/u,
  /\b(?:divorced|widowed)\b/u,
  // Plain disclosures about a person: race or ethnicity as a description of them, and birth dates.
  /\b(?:person|candidate|applicant|individual|he|she|they)\s+(?:is|are|was|were)\s+(?:\w+\s+){0,2}(?:black|white|hispanic|latino|latina|latinx|asian|african|caucasian|indigenous|arab|native american|pacific islander|alaska native)\b/u,
  /\bborn\b[^.]{0,30}\b(?:19|20)\d\d\b/u,
  // Genetic information and family medical history (GINA) and health or medical conditions (ADA), about a person.
  /\bfamily (?:medical )?history\b/u,
  /\bgenetic (?:information|test|tests|testing|predisposition|disorder|disorders|condition|conditions|marker|markers|screening)\b/u,
  /\b(?:predisposition|predisposed|hereditary)\b/u,
  /\b(?:person|candidate|applicant|individual|he|she|they)\b[^.]{0,40}\b(?:genetic|genetics|dna|diagnos(?:is|ed)|medication|prescribed|prescription|surgery|illness|disease|cancer|diabetes|diabetic|hiv|epilepsy|mental health|medical (?:history|condition|leave))\b/u,
  // Criminal history and pay history, which several jurisdictions bar from hiring decisions.
  /\b(?:arrest|arrests|arrested|convicted|conviction|convictions|criminal record|criminal history|felony|felon)\b/u,
  /\b(?:salary|pay|compensation|wage|wages) history\b/u,
  /\b(?:birthday|birthdate|date of birth|dob|birthplace)\b/u,
  // Statements about a person that use an ordinary word for sex or age ("is a man", "the candidate is older").
  /\b(?:is|are|was|were)\s+(?:an?\s+)?(?:man|men|boy|girl|middle-aged)\b/u,
  /\b(?:person|candidate|applicant|individual|he|she|they)\s+(?:is|are|was|were)\s+(?:\w+\s+){0,4}(?:old|older|oldest)\b/u,
];

export function vetSummary(lines: readonly SummaryLine[], ctx: VetContext): VetResult {
  const approved = new Set(ctx.approvedReceiptIds);
  const hidden = ctx.hiddenTerms.map((term) => {
    const n = typeof term === "string" ? normalize(term) : "";
    if (n === "") throw new Error("hidden terms must be non-empty strings");
    return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(n)}(?![\\p{L}\\p{N}])`, "u");
  });
  const required = [...new Set(ctx.counterEvidenceReceiptIds ?? [])];
  for (const id of required) {
    if (!approved.has(id)) throw new Error(`counter-evidence receipt ${id} is not approved`);
  }
  const result: VetResult = { kept: [], dropped: [], complete: true, uncoveredCounterEvidence: [] };
  const drop = (line: SummaryLine, reason: DropReason): void => {
    result.dropped.push({ line, reason });
  };
  for (const line of lines) {
    const text = typeof line.text === "string" ? normalize(line.text) : "";
    if (text === "") drop(line, "empty");
    else if (line.section !== "shows" && line.section !== "does_not_show") drop(line, "invalid_section");
    else if (!Array.isArray(line.citations) || line.citations.length === 0) drop(line, "no_citation");
    else if (line.citations.some((id) => !approved.has(id))) drop(line, "unknown_citation");
    else if (hidden.some((re) => re.test(text))) drop(line, "hidden_term");
    else if (RECOMMENDATION.some((re) => re.test(text))) drop(line, "recommendation_language");
    else if (PROTECTED.some((re) => re.test(text))) drop(line, "protected_trait_language");
    else result.kept.push(line);
  }
  const covered = new Set(result.kept.filter((l) => l.section === "does_not_show").flatMap((l) => l.citations));
  result.uncoveredCounterEvidence = required.filter((id) => !covered.has(id));
  result.complete = result.uncoveredCounterEvidence.length === 0;
  return result;
}
