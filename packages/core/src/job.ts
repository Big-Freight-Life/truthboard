import { HQ_STATES } from "./company";
import { visibleText } from "./consent";
import { BOUNDS, CORE_DIMENSION_IDS, buildDimensionSet, normalizeWeights } from "./scoring";
import { sha256Hex } from "./sha256";

/**
 * J2: jobs, requirements, the clarity check and weights (spec 6, 6a, 7.2; prototype jobs.js, requirements.js and the
 * job editor in app.js). Pure rules only: the server (convex/authz/employerJobs.ts) checks every draft and publish with these,
 * and the page shows the same findings. Job text is untrusted input: nothing here interprets it beyond plain matching.
 */

// ---------- locations ----------

/** U.S. states, D.C. and the territories (the company HQ list), plus New York City, which has its own rules. */
export const JOB_LOCATIONS: readonly (readonly [string, string])[] = Object.freeze([...HQ_STATES.map(([code, name]) => Object.freeze([code, name] as const)), Object.freeze(["NYC", "New York City, New York"] as const)]);
const LOCATION_NAMES: ReadonlyMap<string, string> = new Map(JOB_LOCATIONS.map(([code, name]) => [code, name]));

/** "Austin, Texas", or the location's own name when no city is given (prototype `locationLabel`). */
export function jobLocationLabel(code: string, city: string): string {
  const name = LOCATION_NAMES.get(code) ?? "";
  const place = visibleText(city);
  if (!place) return name;
  return code === "NYC" ? `${place}, New York` : `${place}, ${name}`;
}

/**
 * Where AI ratings are on before operators manage the list (CP1 replaces this with `ratingStates`, spec 8.5 C10:
 * off in every state but Texas until counsel signs off). Unknown codes are off. It decides only what the editor
 * shows (the AI ratings line and the "enough evidence" setting); nothing here turns a rating on anywhere else.
 */
const RATINGS_STATES_DEFAULT: ReadonlySet<string> = new Set(["TX"]);
export function ratingsOnByDefault(code: string): boolean {
  return RATINGS_STATES_DEFAULT.has(code);
}

// ---------- fields ----------

export const EMPLOYMENT_TYPES = Object.freeze(["Full-time", "Part-time", "Contract", "Temporary", "Internship", "Other"] as const);
export const WORK_MODES = Object.freeze(["On-site", "Hybrid", "Remote"] as const);
export const PAY_PERIODS = Object.freeze(["year", "hour"] as const);
export type PayPeriod = (typeof PAY_PERIODS)[number];
export const CLOSE_REASONS = Object.freeze(["filled", "other"] as const);
export type CloseReason = (typeof CLOSE_REASONS)[number];

export const MAX_JOB_TITLE = 120;
export const MAX_JOB_DESCRIPTION = 5000;
export const MAX_JOB_CITY = 80;
export const MAX_OPENINGS = 1000;
export const MAX_PAY = 100_000_000;
export const MIN_SAMPLES_RANGE = Object.freeze([1, 4] as const);
export const DEFAULT_MIN_SAMPLES = 2;
export const MAX_REQUIREMENT_NAME = 60;
export const MAX_REQUIREMENT_EVIDENCE = 160;
export const MAX_JUSTIFICATION = 300;
/** Words a description needs before it publishes (prototype clarity check; owner decision 2026-12-14). */
export const MIN_DESCRIPTION_WORDS = 40;

// ---------- requirements ----------

export const MAX_OWN_REQUIREMENTS = 4;
export const OWN_TOTAL_MAX = Math.round(BOUNDS.customTotalMax * 100);
export type RequirementKind = "core" | "own";

/** Emphasis bounds in whole percent, from core BOUNDS (spec 7.2): core 10–50, own 5–20. */
export function requirementBounds(kind: RequirementKind): readonly [number, number] {
  const b = kind === "core" ? BOUNDS.core : BOUNDS.custom;
  return [Math.round(b.min * 100), Math.round(b.max * 100)];
}

export interface LibraryRequirement {
  readonly key: string;
  readonly name: string;
  readonly evidence: string;
  /** One of the four core requirements (never suggested, always on every job). */
  readonly core: boolean;
  /** Offered when the description matches nothing. */
  readonly common: boolean;
  readonly match: RegExp | null;
}

const lib = (key: string, name: string, evidence: string, match: RegExp | null, opts: { core?: boolean; common?: boolean } = {}): LibraryRequirement =>
  Object.freeze({ key, name, evidence, match, core: opts.core ?? false, common: opts.common ?? false });

/** Common requirements with the keyword rules that suggest them from a description (prototype REQ_LIBRARY). */
export const REQUIREMENT_LIBRARY: readonly LibraryRequirement[] = Object.freeze([
  lib("ai_tool_depth", "AI tool depth", "Work that connects a model to other tools, data or steps, and compares approaches.", /\b(ai|llms?|generative|machine learning|models?)\b/i, { core: true }),
  lib("shipped_work", "Shipped work", "Something other people use, with a result that can be checked.", /\b(ship\w*|launch\w*|deliver\w*|in production|roll(ed)? out)\b/i, { core: true, common: true }),
  lib("ai_judgment", "AI judgment", "Examples of checking, correcting or escalating model output, and of deciding when not to use AI.", /\b(never answer|need a person|needs a person|human review|escalat\w*|evaluate model)\b/i, { core: true }),
  lib("recency", "Recency", "How recent the newest approved work is.", null, { core: true, common: true }),
  lib("custom_support_ops", "Support-queue automation", "Work that routes, triages or answers a customer support queue.", /\b(support|tickets?|helpdesk|customer service)\b/i),
  lib("ops_automation", "Operations automation", "Scripts or tools that remove repeat work in operations, shown in a repo, demo or write-up.", /\b(automat\w*|scripts?|workflows?)\b/i),
  lib("dashboards", "Reporting and dashboards", "A dashboard or report other people rely on to plan or track work.", /\b(dashboards?|reports?|reporting|analytics|metrics)\b/i),
  lib("exception_flags", "Exception flagging", "Rules or tools that decide what gets flagged for a person, and how those rules were checked.", /\b(exceptions?|flag\w*|alerts?|anomal\w*)\b/i),
  lib("testing", "Testing and evaluation", "Tests, test sets or evaluations that show how the work was checked before people relied on it.", /\b(test\w*|evaluat\w*|qa)\b/i, { common: true }),
  lib("integrations", "Systems integration", "Work that connects two or more systems through APIs, data feeds or webhooks.", /\b(apis?|integrat\w*|webhooks?)\b/i),
  lib("data_quality", "Data quality", "Work that cleans, checks or reconciles data, including how errors were caught.", /\b(data|spreadsheets?|sql|databases?|reconcil\w*)\b/i),
  lib("written_explanation", "Written explanations", "Write-ups or docs that explain a system or a decision to other people.", /\b(document\w*|write-ups?|writing|explain\w*)\b/i, { common: true }),
  lib("user_collab", "Building with users", "Evidence of turning what operators or users asked for into a working tool.", /\b(work with|partner\w*|stakeholders?|shift leads|support leads)\b/i),
]);

export interface CoreRequirement {
  readonly key: (typeof CORE_DIMENSION_IDS)[number];
  readonly name: string;
  readonly evidence: string;
}

/** The four core requirements, in the order of core CORE_DIMENSION_IDS, with their fixed wording. */
export const CORE_REQUIREMENTS: readonly CoreRequirement[] = Object.freeze(
  CORE_DIMENSION_IDS.map((key) => {
    const entry = REQUIREMENT_LIBRARY.find((l) => l.key === key)!;
    return Object.freeze({ key, name: entry.name, evidence: entry.evidence });
  }),
);

/** Wording as compared: what a reader sees, lower-cased, runs of whitespace as one space. */
function wording(text: string): string {
  return visibleText(text).toLowerCase().replace(/\s+/g, " ");
}

/**
 * An own requirement's key comes from its wording, so assessments are keyed to the wording (spec 6a): library wording
 * keeps a stable library key and any edit gives a new one; restoring the library wording restores the key. Keys are
 * always valid company-defined dimension ids (`custom_…`) and can never equal a core key.
 */
export function requirementKey(name: string, evidence: string): string {
  const n = wording(name);
  const e = wording(evidence);
  const known = REQUIREMENT_LIBRARY.find((l) => !l.core && wording(l.name) === n && wording(l.evidence) === e);
  if (known) return known.key.startsWith("custom_") ? known.key : `custom_${known.key}`;
  return `custom_w${sha256Hex(`${n}|${e}`).slice(0, 24)}`;
}

// ---------- person wording ----------

export type PersonCategory = "age" | "fit" | "personality" | "personal" | "appearance";

/** Under, over and their kin, before a number that may be an age. */
const AGE_COMPARE = String.raw`(?:under|over|below|above|younger than|older than)`;
/** A spelled-out number from twenty to ninety-nine. */
const SPELLED_AGE = String.raw`(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?`;
/** A two-digit number or a spelled-out one from twenty to ninety-nine. */
const AGE_NUMBER = String.raw`(?:\d{2}|${SPELLED_AGE})`;
/** Short words ending in "s" that are not plural nouns, so "over 50 is too old" is not read as a count. */
const NOT_A_NOUN = String.raw`(?:is|was|has|as|us|this|its|his|hers|ours|plus|less|unless|across|always|perhaps|thus|yes|does)`;
/**
 * What a count or a measure is followed by, so the number is not an age: "%", "of" ("over 30 of our customers"),
 * hundred/thousand/million/billion, a unit ("hours", "lbs", "miles", "people"...), years (not "year olds"; years are left
 * to the years-old and person parts), or any other plural noun ("over 20 companies", "over 50 applicants").
 */
const MEASURE_UNITS = String.raw`percent|per|hundred|thousand|million|billion|k|mi|km|ft|lbs?|kg|usd|hours?|hrs?|minutes?|mins?|seconds?|secs?|days?|weeks?|months?|miles?|meters?|metres?|feet|pounds?|kilos?|dollars?|people|persons|staff|personnel|an?\s+(?:hour|day|week|month|year)`;
const COUNT_OR_MEASURE = String.raw`(?![\s+]*(?:%|(?:years?|yrs)\b(?![\s-]*olds?\b)|(?:of|${MEASURE_UNITS})\b|(?!${NOT_A_NOUN}\b)[a-z]+s\b))`;
/**
 * Years that are a length of work, not an age, after a number that follows a person: "years of experience", "years'
 * experience", "years in sales", "years building tools". Bare "years" and "years old" are not; "years of age" is caught by the
 * years-old part of the age rule.
 */
const YEARS_OF_WORK = String.raw`(?:years?|yrs)\b(?=\s*['’]|\s+(?:of|in|at|on|with|experience|exp|working|building|doing|leading|managing|professional|relevant|hands-on)\b)`;
/** A unit after a number that follows a person, so "new hires under 90 days" and "candidates under 50 miles" are not ages. */
const PERSON_UNIT = String.raw`(?![\s+]*(?:%|${YEARS_OF_WORK}|(?:${MEASURE_UNITS})\b))`;
/**
 * Up to two words before the noun or unit of a count ("10-15 team members", "20-30 inbound tickets", "15-20 vacation
 * days"), but never a preference, limit or age word ("25-35 preferred as interns" is an age). "younger", "aged" and
 * "ages" are age words that block on their own; "of" right after a number is a count ("10-15 of our customers").
 */
const COUNT_LEAD = String.raw`(?!(?:only|prefer\w*|ideal\w*|are|is|be|who|or|and|to|than|under|over|younger|older|years?|yrs|olds?|aged?|ages)\b)[a-z]+\s+`;
/**
 * A unit, "of", a slash ("50/50") or a plural noun other than years, after a number that follows a person, perhaps with
 * up to two words first ("of age" is an age word).
 */
const countAfter = (leads: string) =>
  String.raw`[\s+]*(?:%|/|${YEARS_OF_WORK}|${leads}(?:(?:of|${MEASURE_UNITS})\b|(?!(?:${NOT_A_NOUN}|years|yrs|olds)\b)[a-z]+s\b))`;
/** A count straight after the number, with no words before its noun or unit. */
const COUNT_AFTER = countAfter("");
/** A count with up to two words before its noun or unit. */
const COUNT_AFTER_LEADS = countAfter(String.raw`(?:${COUNT_LEAD}){0,2}`);
/** Not a count, words allowed before the noun: for a number a few words after the person ("hires get 15-20 paid vacation days"). */
const PERSON_COUNT = String.raw`(?!${COUNT_AFTER_LEADS})`;
/** Not a count, no words allowed before the noun: for a number straight after the person ("Candidates 25-35 get priority interviews"). */
const NEXT_TO_PERSON_COUNT = String.raw`(?!${COUNT_AFTER})`;
/** A person, before under/over N: then the number is an age unless a unit follows ("candidates over 50 need not apply"). */
const PERSON_BEFORE = String.raw`(?:anyone|anybody|someone|somebody|nobody|everyone|people|persons?|candidates?|applicants?|hires?|workers?|individuals?|graduates?|those|men|women)`;
/** A two-digit number that is not part of money, a longer number or a decimal ("$50-60", "2020", "1.25"). */
const TWO_DIGITS = String.raw`(?<![$£€¥\d.,])\d{2}(?![\d.,]?\d)`;
/** A two-digit or spelled-out age after a person ("28", "twenty-eight"). */
const PERSON_NUMBER = String.raw`(?:${TWO_DIGITS}|${SPELLED_AGE})`;
/**
 * A person noun and, within three words in the same sentence, a two-digit or spelled-out range ("25-35", "25 to 35",
 * "twenty to thirty"), "NN+" or "who are NN", with no count or measure after it: "Applicants 25-35 only", "We want
 * people who are 28", "Candidates 21+". "NN+ years" is experience unless "old" follows. "You" counts only as "you are
 * NN" or "you're NN", so duty text ("you will handle 20-30 inbound tickets") is not an age. Not "candidates with 20+
 * years of experience" or "hires get 15-20 paid vacation days". Straight after the person word the count's noun or unit
 * must come next ("Candidates 25-35 get priority interviews" is an age); a few words later, up to two words may come
 * before it. A range of measures after "are NN" is not an age ("you are 15 to 20 minutes from downtown"). "Hire" as a
 * verb ("we hire", "to hire") may also have words before the noun ("we hire 10-15 summer interns").
 */
const personNumber = (notCount: string, count: string) =>
  [
    String.raw`${TWO_DIGITS}\s*(?:-|–|—|to)\s*${TWO_DIGITS}${notCount}`,
    String.raw`${SPELLED_AGE}(?:\s*[–—]\s*|\s+(?:-|to)\s+)${SPELLED_AGE}${notCount}`,
    String.raw`${TWO_DIGITS}(?=\s*\+(?!\s*(?:years?|yrs)\b(?![\s-]*olds?\b))${notCount})`,
    String.raw`(?:who\s+(?:are|is)|are|is|be)\s+${onePersonNumber(notCount, count)}`,
  ].join("|");
/** "NN", but not the start of a range of measures ("15 to 20 minutes"). */
const onePersonNumber = (notCount: string, count: string) =>
  String.raw`${PERSON_NUMBER}(?!\s*(?:-|–|—|to)\s*${PERSON_NUMBER}${count})${notCount}`;
/** Between words in one sentence. */
const IN_SENTENCE = String.raw`[^\w.;!?\n]+`;
/** "hire" or "hires" as a verb: after a pronoun, "to", "will" or "'ll" ("we hire 10-15 summer interns"). */
const HIRE_VERB = String.raw`(?<=(?:\b(?:we|they|you|i|to|will)|['’]ll)\s+)hires?`;
const PERSON_AGE_NUMBER = String.raw`(?:${HIRE_VERB}(?:${IN_SENTENCE}[\w'’-]+){0,3}?${IN_SENTENCE}(?:${personNumber(PERSON_COUNT, COUNT_AFTER_LEADS)})|(?!${HIRE_VERB}\b)${PERSON_BEFORE}(?:${IN_SENTENCE}(?:${personNumber(NEXT_TO_PERSON_COUNT, COUNT_AFTER)})|(?:${IN_SENTENCE}[\w'’-]+){1,3}?${IN_SENTENCE}(?:${personNumber(PERSON_COUNT, COUNT_AFTER_LEADS)}))|you(?:\s+are|['’]re)\s+${onePersonNumber(NEXT_TO_PERSON_COUNT, COUNT_AFTER)})`;
/**
 * A two-digit or spelled-out number, then "and/or" a comparison. Under, over, below and above need a person word within
 * three words before the number ("Applicants 30 and under", "Candidates must be 40 or over"; not "orders of 50 and
 * over", "a CSAT of 90 and above"); "30 or younger" and "40 or older" are ages on their own.
 */
const NUMBER_THEN_COMPARE = String.raw`(?:${PERSON_BEFORE}(?:${IN_SENTENCE}[\w'’-]+){0,3}?${IN_SENTENCE}(?:${TWO_DIGITS}|${SPELLED_AGE})\s+(?:and|or)\s+(?:under|over|below|above)\b${COUNT_OR_MEASURE}|(?:${TWO_DIGITS}|${SPELLED_AGE})\s+(?:and|or)\s+(?:younger|older)\b)`;
const DECADES = String.raw`(?:twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties|[2-9]0s)`;

/**
 * The age rule. Longer forms come before the single words, so the whole preference is the match:
 * - a person being under or over N years ("must be under 30 years");
 * - a person under or over N unless a unit follows ("candidates over 50 need not apply", "applicants over 30 years";
 *   not "new hires under 90 days" or "candidates under 50 miles");
 * - a person and a two-digit range, "NN+" or "who are NN" close after it, with no count or measure following
 *   ("Applicants 25-35 only", "We want people who are 28": `PERSON_AGE_NUMBER`);
 * - under, over, below, above, younger than or older than a two-digit or spelled-out number that isn't a count or a
 *   measure ("applicants must be under 30", "over 50 is too old"; not "over 40 hours", "under 50 lbs", "over 20
 *   companies", "over 30 of our customers", "over 10 million users": round 4), also "under 30s" and "the over-50s";
 * - a person, then a number and "and/or" a comparison: "Applicants 30 and under", "Candidates 50 or over"; or a number
 *   and "or younger/older" on its own (not "$30 and under", "orders of 50 and over");
 * - N years old, N years of age, N yrs old, a 30-year-old;
 * - "in their twenties", "late thirties", "mid-forties", "their 20s";
 * - then the age words. A bare "age", "ages" or "aged" may be part of an equal-opportunity statement (see
 *   `equalOpportunityAge`, whose scan of the following sentence catches "regardless of age. Must be under 30").
 * "over 5 years' experience", "for over 10 years, we've built" and "over 3 years building tools" are not ages
 * (round 3 of the J2 review).
 */
const AGE_RULE = new RegExp(
  String.raw`\b(` +
    [
      String.raw`(?:be|are|is)\s+${AGE_COMPARE}\s+${AGE_NUMBER}\s*(?:years?|yrs)`,
      String.raw`${PERSON_BEFORE}\s+${AGE_COMPARE}\s+${AGE_NUMBER}\b${PERSON_UNIT}`,
      PERSON_AGE_NUMBER,
      NUMBER_THEN_COMPARE,
      String.raw`${AGE_COMPARE}[\s-]+${AGE_NUMBER}(?:['’]?s)?\b${COUNT_OR_MEASURE}`,
      String.raw`\d+[\s-]*(?:years?|yrs)\.?[\s-]+(?:old|of age)`,
      String.raw`(?:in\s+(?:their|your|his|her)\s+|(?:early|mid|late)[- ])${DECADES}`,
      String.raw`young\w*|youthful|energetic|digital natives?|recent (?:college )?grad\w*|mature|millennials?|gen[- ]?z|ages?|aged`,
    ].join("|") +
    String.raw`)\b`,
  "i",
);

/**
 * Wording that describes the person rather than the work (prototype PERSON_RULES, moved into core so requirements,
 * job requests, comments and feedback share one rule). Evidence of work can't show any of these, and most are proxies
 * for protected traits.
 */
export const PERSON_RULES: readonly (readonly [RegExp, string, PersonCategory])[] = Object.freeze([
  Object.freeze([AGE_RULE, "age", "age"] as const),
  Object.freeze([/\b(culture[- ]?(?:fit|add)|fits? (?:in )?(?:with )?(?:our|the) (?:culture|team)|fit in)\b/i, "whether someone fits in", "fit"] as const),
  Object.freeze([/\b(personalit\w*|attitude|passionate|passion|charism\w*|outgoing|introvert\w*|extrovert\w*|likeab\w*|(?<!-)friendly|bubbly|rock ?stars?|ninjas?|self-starters?|hungry|hustle\w*|go-getters?|team players?|people person|vibes?)\b/i, "personality", "personality"] as const),
  Object.freeze([/\b(native (?:english )?speakers?|gender|male|female|men|women|married|single parent|pregnan\w*|maternity|religio\w*|christian|muslim|church|nationality|citizens? only|race(?!\s+conditions?)|racial|ethnic\w*|able-bodied|physically fit|healthy|childless|no kids|family status)\b/i, "a personal characteristic", "personal"] as const),
  Object.freeze([/\b(attractive|good-looking|appearance|well-groomed)\b/i, "appearance", "appearance"] as const),
]);

export interface PersonHit {
  word: string;
  what: string;
  category: PersonCategory;
}

/**
 * Text as the rules read it: what a person sees (NFKC, so fullwidth letters become plain ones; invisible characters such
 * as zero-width spaces and soft hyphens removed). Any value is coerced to a string first, so no caller can skip this.
 * Known limit: lookalike letters from other scripts (a Cyrillic "у" for "y") and spaced-out letters ("y o u n g") are not
 * caught; people still review what is published.
 */
const ruleText = (text: unknown): string => visibleText(String(text ?? ""));

/** The first rule that matches, with the matched word, or null. */
export function personWording(text: string): PersonHit | null {
  const visible = ruleText(text);
  for (const [re, what, category] of PERSON_RULES) {
    const m = visible.match(re);
    if (m) return { word: m[0], what, category };
  }
  return null;
}

/** Every rule that matches, in rule order, one hit per rule. */
function personHits(text: string): PersonHit[] {
  const visible = ruleText(text);
  const hits: PersonHit[] = [];
  for (const [re, what, category] of PERSON_RULES) {
    const m = visible.match(re);
    if (m) hits.push({ word: m[0], what, category });
  }
  return hits;
}

// ---------- content ----------

export type RequirementInput =
  | { kind: "core"; key: string; weight: number; justification?: string | null }
  | { kind: "own"; name: string; evidence: string; weight: number; justification?: string | null };

export interface JobRequirement {
  key: string;
  kind: RequirementKind;
  name: string;
  evidence: string;
  /** Emphasis in whole percent. */
  weight: number;
  /** Optional: a span of the description, word for word, that explains the emphasis. No AI drafts it yet (AG1/AG2). */
  justification: string | null;
}

export interface JobContentInput {
  title: string;
  description: string;
  location: string;
  city: string;
  employmentType: string;
  workMode: string;
  payMin: number | null;
  payMax: number | null;
  payPeriod: PayPeriod;
  openings: number;
  minSamples: number;
  requirements: RequirementInput[];
}

export interface JobContent extends Omit<JobContentInput, "requirements"> {
  requirements: JobRequirement[];
}

export type JobContentProblem =
  | "title_required" | "title_too_long" | "description_too_long" | "location_invalid" | "city_too_long"
  | "employment_type_invalid" | "work_mode_invalid" | "pay_period_invalid" | "pay_invalid" | "openings_invalid"
  | "min_samples_invalid" | "core_requirements" | "too_many_requirements" | "requirement_too_long" | "weight_invalid"
  | "justification_too_long" | "justification_not_quoted";

const isWhole = (n: unknown, lo: number, hi: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= lo && n <= hi;
const length = (s: string) => Array.from(s).length;
const squash = (s: string) => visibleText(s).replace(/\s+/g, " ");

/**
 * Checks a draft as the editor sends it and returns what the server stores. A draft may still have clarity-check
 * findings (a partial pay range, a blank own requirement, weights out of bounds): those block publishing, not saving.
 * The core four are rebuilt from the library by key, first and in order, so no request can rename, re-describe,
 * reorder or remove one; own requirements get their key from their wording here, never from the request.
 */
export function checkJobContent(input: JobContentInput): { content: JobContent } | { problem: JobContentProblem } {
  const title = visibleText(String(input.title ?? ""));
  if (!title) return { problem: "title_required" };
  if (length(title) > MAX_JOB_TITLE) return { problem: "title_too_long" };
  const description = String(input.description ?? "").normalize("NFKC").replace(/\p{Default_Ignorable_Code_Point}/gu, "").trim();
  if (length(description) > MAX_JOB_DESCRIPTION) return { problem: "description_too_long" };
  if (typeof input.location !== "string" || !LOCATION_NAMES.has(input.location)) return { problem: "location_invalid" };
  const city = visibleText(String(input.city ?? ""));
  if (length(city) > MAX_JOB_CITY) return { problem: "city_too_long" };
  if (!(EMPLOYMENT_TYPES as readonly string[]).includes(input.employmentType)) return { problem: "employment_type_invalid" };
  if (!(WORK_MODES as readonly string[]).includes(input.workMode)) return { problem: "work_mode_invalid" };
  if (!(PAY_PERIODS as readonly string[]).includes(input.payPeriod)) return { problem: "pay_period_invalid" };
  for (const pay of [input.payMin, input.payMax]) if (pay !== null && !isWhole(pay, 0, MAX_PAY)) return { problem: "pay_invalid" };
  if (!isWhole(input.openings, 1, MAX_OPENINGS)) return { problem: "openings_invalid" };
  if (!isWhole(input.minSamples, MIN_SAMPLES_RANGE[0], MIN_SAMPLES_RANGE[1])) return { problem: "min_samples_invalid" };

  const reqs = Array.isArray(input.requirements) ? input.requirements : [];
  const core = reqs.slice(0, CORE_REQUIREMENTS.length);
  if (core.length !== CORE_REQUIREMENTS.length || core.some((r, i) => r?.kind !== "core" || r.key !== CORE_REQUIREMENTS[i]!.key)) return { problem: "core_requirements" };
  const owned = reqs.slice(CORE_REQUIREMENTS.length);
  if (owned.some((r) => r?.kind !== "own")) return { problem: "core_requirements" };
  if (owned.length > MAX_OWN_REQUIREMENTS) return { problem: "too_many_requirements" };

  const descriptionWords = squash(description).toLowerCase();
  const requirements: JobRequirement[] = [];
  for (const [i, r] of reqs.entries()) {
    if (!isWhole(r.weight, 0, 100)) return { problem: "weight_invalid" };
    let justification: string | null = null;
    if (r.justification != null && squash(String(r.justification))) {
      justification = squash(String(r.justification));
      if (length(justification) > MAX_JUSTIFICATION) return { problem: "justification_too_long" };
      if (!descriptionWords.includes(justification.toLowerCase())) return { problem: "justification_not_quoted" };
    }
    if (r.kind === "core") {
      const c = CORE_REQUIREMENTS[i]!;
      requirements.push({ key: c.key, kind: "core", name: c.name, evidence: c.evidence, weight: r.weight, justification });
      continue;
    }
    const name = visibleText(String(r.name ?? ""));
    const evidence = visibleText(String(r.evidence ?? ""));
    if (length(name) > MAX_REQUIREMENT_NAME || length(evidence) > MAX_REQUIREMENT_EVIDENCE) return { problem: "requirement_too_long" };
    requirements.push({ key: requirementKey(name, evidence), kind: "own", name, evidence, weight: r.weight, justification });
  }

  return {
    content: {
      title, description, location: input.location, city, employmentType: input.employmentType, workMode: input.workMode,
      payMin: input.payMin, payMax: input.payMax, payPeriod: input.payPeriod, openings: input.openings, minSamples: input.minSamples, requirements,
    },
  };
}

// ---------- weights ----------

export type WeightsProblem = "total" | "out_of_bounds" | "own_total";

/**
 * Whether whole-percent emphasis is publishable (spec 7.2): each weight within its kind's bounds, own requirements at
 * most 30% together, 100% in total. Valid weights are exactly those core `normalizeWeights` accepts unchanged.
 */
export function weightsProblem(kinds: readonly RequirementKind[], weights: readonly number[]): WeightsProblem | null {
  if (weights.length !== kinds.length || weights.some((w) => !Number.isInteger(w))) return "total";
  if (weights.some((w, i) => { const [lo, hi] = requirementBounds(kinds[i]!); return w < lo || w > hi; })) return "out_of_bounds";
  if (weights.reduce((a, w, i) => a + (kinds[i] === "own" ? w : 0), 0) > OWN_TOTAL_MAX) return "own_total";
  if (weights.reduce((a, w) => a + w, 0) !== 100) return "total";
  // Belt and braces: the same set through core normalization must come back unchanged.
  const ownIds = kinds.flatMap((k, i) => (k === "own" ? [`custom_${i}`] : []));
  const set = buildDimensionSet(ownIds.map((id) => ({ id })));
  if (!set.ok) return "total";
  const proposed: Record<string, number> = Object.create(null);
  let own = 0;
  let core = 0;
  kinds.forEach((k, i) => { proposed[k === "own" ? ownIds[own++]! : CORE_DIMENSION_IDS[core++]!] = weights[i]! / 100; });
  const norm = normalizeWeights(proposed, ownIds.map((id) => ({ id })));
  return norm.ok && !norm.adjusted ? null : "out_of_bounds";
}

/**
 * "Spread evenly" (prototype balancedWeights): own requirements share 30% (at most 20% each), the core four share the
 * rest, as evenly as whole percents allow, earlier ones taking the odd percent.
 */
export function balancedWeights(kinds: readonly RequirementKind[]): number[] {
  const nOwn = kinds.filter((k) => k === "own").length;
  const nCore = kinds.length - nOwn;
  if (nCore === 0) return [];
  const [, ownHi] = requirementBounds("own");
  const each = nOwn ? Math.min(ownHi, Math.floor(OWN_TOTAL_MAX / nOwn)) : 0;
  const coreLeft = 100 - each * nOwn;
  const base = Math.floor(coreLeft / nCore);
  let extra = coreLeft - base * nCore;
  return kinds.map((k) => (k === "own" ? each : base + (extra-- > 0 ? 1 : 0)));
}

/**
 * "Scale to fit" (J2 review): the one-click fix for emphasis out of range. Keeps the recruiter's emphasis as close as
 * the bounds allow (core `normalizeWeights`: scaled to 100%, then the nearest weights within each requirement's range
 * and the 30% own total), in whole percents. Own and core requirements are rounded as two groups (largest remainder),
 * so rounding can't push the own total over 30%. Falls back to `balancedWeights` when there is nothing to scale (all
 * zero, not numbers, or the wrong count).
 */
export function scaleWeights(kinds: readonly RequirementKind[], weights: readonly number[]): number[] {
  const even = balancedWeights(kinds);
  if (weights.length !== kinds.length || weights.some((w) => typeof w !== "number" || !Number.isFinite(w) || w < 0)) return even;
  const ownIds = kinds.flatMap((k, i) => (k === "own" ? [`custom_${i}`] : []));
  const ids: string[] = [];
  let own = 0;
  let core = 0;
  const proposed: Record<string, number> = Object.create(null);
  kinds.forEach((k, i) => {
    const id = k === "own" ? ownIds[own++]! : CORE_DIMENSION_IDS[core++]!;
    ids.push(id);
    proposed[id] = weights[i]!;
  });
  const norm = normalizeWeights(proposed, ownIds.map((id) => ({ id })));
  if (!norm.ok) return even;
  const exact = ids.map((id) => norm.weights[id]! * 100);
  const out = new Array<number>(kinds.length).fill(0);
  const roundGroup = (idx: number[], target: number) => {
    const floors = idx.map((i) => Math.floor(exact[i]! + 1e-9));
    let left = target - floors.reduce((a, b) => a + b, 0);
    const order = [...idx.keys()].sort((a, b) => (exact[idx[b]!]! - floors[b]!) - (exact[idx[a]!]! - floors[a]!) || a - b);
    idx.forEach((i, k) => (out[i] = floors[k]!));
    for (const k of order) if (left-- > 0) out[idx[k]!]! += 1;
  };
  const ownIdx = kinds.flatMap((k, i) => (k === "own" ? [i] : []));
  const coreIdx = kinds.flatMap((k, i) => (k === "core" ? [i] : []));
  const ownTarget = Math.round(ownIdx.reduce((a, i) => a + exact[i]!, 0));
  roundGroup(ownIdx, ownTarget);
  roundGroup(coreIdx, 100 - ownTarget);
  return weightsProblem(kinds, out) === null ? out : even;
}

// ---------- clarity check ----------

export interface Finding {
  id: string;
  /** Must-fix: blocks publishing. Every other finding is a suggestion the recruiter may decline (spec 6a). */
  required: boolean;
  title: string;
  text: string;
  /** A one-click fix: replace `from` with `to`, or append `to` when there is no `from`. */
  from?: string;
  to?: string;
}

const PROTOTYPE_AGE = /\b(young and energetic|digital native|young)\b/i;
/** "age" or "aged" on its own names the trait without saying which age. */
const BARE_AGE = /^(?:ages?|aged)$/i;
/** The phrases an equal-opportunity statement opens its list of traits with. */
const EQUAL_OPPORTUNITY_LEADS = /\b(?:regardless of|without regard to|irrespective of|no matter)\s+/gi;
/** A trait list: letters, spaces, commas, hyphens, slashes and apostrophes only, so no number hides in it. */
const TRAIT_LIST = /^[\p{L}'’/\s,-]*$/u;
/** At most this many traits, of at most this many words each ("sexual orientation", "national origin"). */
const MAX_TRAITS = 25;
const MAX_TRAIT_WORDS = 3;
/** "people of all ages", "applicants of any age". */
const ALL_OR_ANY = /\b(?:all|any)\s+$/i;
/** How many words before the age word, in its sentence, are checked for a number. */
const AGE_WINDOW = 4;
/** After an exempt age word, anything here in the rest of its own sentence makes it a preference. */
const AGE_PREFERENCE_AFTER = /\d|\b(?:under|over|below|above|younger|older|prefer\w*|ideal\w*|only|between|range|limits?|requirements?|minimum|maximum|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)\b/i;
/**
 * In the sentence after an exempt age word, only age-shaped wording makes it a preference (round 4), so ordinary
 * boilerplate ("call 555-0100", "a 401k after 90 days", "we only consider applicants authorized to work") follows a
 * statement without blocking it: a range of two-digit or spelled-out ages ("25 to 35", "25-35", "twenty to thirty"; not
 * a count such as "10 or 12 offices"), "21+" (not "10+ years"), a decade ("twenties"), "younger" or "older" (not "older
 * systems"), or a preference word tied to an age within five
 * words ("we prefer candidates around 30"). The age rule's own parts ("under 30", "30 years old", "in their twenties")
 * are matches of their own, so they block wherever they are.
 */
/** Things, not people, that can be "older" or "younger": "older systems", "younger codebases". */
const OLDER_THINGS = String.raw`(?:systems?|versions?|code(?:bases?)?|releases?|software|hardware|machines?|models?|browsers?|devices?|platforms?|products?|data|records?|files?|apps?|applications?|tools?|infrastructure|stacks?|builds?|branches|apis?|librar(?:y|ies)|technolog(?:y|ies)|equipment|vehicles?|buildings?|tickets?|accounts?|projects?|posts?|messages?|emails?|entries|items?|content|features?|frameworks?|companies|company|markets?)`;
const AGE_SHAPED_NEXT = new RegExp(
  [
    String.raw`\b\d{2}\s*(?:-|–|—|to|and|or)\s*\d{2}\b${PERSON_COUNT}`,
    String.raw`\b\d{2}\s*\+(?!\s*(?:years?|yrs)\b)`,
    String.raw`\b(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ]\w+)?\s+(?:-|–|to|and|or)\s+(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)`,
    String.raw`\b${DECADES}\b`,
    String.raw`\b(?:younger|older)\b(?!\s+${OLDER_THINGS}\b)`,
    String.raw`\b(?:prefer\w*|ideal\w*|only|between)\W+(?:\w+\W+){0,4}?${AGE_NUMBER}\b${COUNT_OR_MEASURE}`,
  ].join("|"),
  "i",
);
const words = (text: string): string[] => text.match(/[^\s.,;:!?()]+/gu) ?? [];
/** Where the sentence that `text` begins in ends (just past its full stop), or the text's length. */
const sentenceEnd = (text: string): number => {
  const m = /[.;!?\n](?=\s|$)/.exec(text);
  return m ? m.index + 1 : text.length;
};

/** Whether the text before an age word (in its sentence) ends in an equal-opportunity lead and a short trait list. */
function inEqualOpportunityList(before: string): boolean {
  const lead = [...before.matchAll(EQUAL_OPPORTUNITY_LEADS)].at(-1);
  if (!lead) return false;
  const list = before.slice(lead.index + lead[0].length);
  if (!TRAIT_LIST.test(list)) return false;
  const traits = list.split(/,|\band\/or\b|\band\b|\bor\b/i).map((t) => t.trim()).filter((t) => t.length > 0);
  return traits.length <= MAX_TRAITS && traits.every((t) => t.split(/\s+/).length <= MAX_TRAIT_WORDS);
}

/**
 * Whether an age word is only part of an equal-opportunity statement: a bare "age" or "ages" after "regardless of /
 * without regard to / irrespective of / no matter" and a list of short traits, or after "all" or "any"; with no
 * number among the four words before it (in its sentence), no number, spelled-out age, range, limit or preference
 * word ("under", "older", "preferably", "ideally", "only", "between"...) in the rest of its sentence, and nothing
 * age-shaped in the next sentence (`AGE_SHAPED_NEXT`).
 * So "aged 25", "ages 20-30", "age limit", "age under 30", "age of 18" and "regardless of age, but ideally 25 to 35"
 * never are. Anything else (when in doubt) is a preference and a must-fix (re-review of J2, rounds 2 to 4).
 */
function equalOpportunityAge(text: string, word: string, index: number): boolean {
  if (!BARE_AGE.test(word)) return false;
  const sentence = text.slice(0, index).search(/[^.;!?\n]*$/);
  const before = text.slice(sentence, index);
  if (!inEqualOpportunityList(before) && !ALL_OR_ANY.test(before)) return false;
  if (words(before).slice(-AGE_WINDOW).some((w) => /\d/.test(w))) return false;
  const after = text.slice(index + word.length);
  const own = sentenceEnd(after);
  if (AGE_PREFERENCE_AFTER.test(after.slice(0, own))) return false;
  const next = after.slice(own);
  return !AGE_SHAPED_NEXT.test(next.slice(0, sentenceEnd(next)));
}

/** Whether every age match in the text is only part of an equal-opportunity statement. */
function onlyEqualOpportunityAge(text: string): boolean {
  const visible = ruleText(text);
  return [...visible.matchAll(new RegExp(AGE_RULE.source, "gi"))].every((m) => equalOpportunityAge(visible, m[0], m.index));
}
const HYPE = /\b(rockstar|ninja|guru)\b/i;
const PROOF = /\b(video|repo|walkthrough|write-up|portfolio)\b/i;
const PROOF_TEXT = "Show us a video, repo or write-up of AI used in real support work.";

/**
 * The description's findings. Age and appearance wording in the title or description is a must-fix; other wording
 * about the person (fit, personality, personal characteristics), and "age" inside an equal-opportunity statement (see
 * `equalOpportunityAge`), is a suggestion, because such a statement names protected traits without preferring one
 * (owner decision 2026-12-14; review and re-review of J2). A pay range is required in every location (owner decision 2026-12-14), as are 40 words. The range is
 * the structured minimum and maximum candidates are shown: a range written only in the description doesn't count
 * ("$0 to $0" would), unlike the prototype.
 */
function descriptionFindings(c: JobContent): Finding[] {
  const rows: Finding[] = [];
  const text = `${c.title}\n${c.description}`;
  for (const hit of personHits(text)) {
    if (hit.category === "age" && onlyEqualOpportunityAge(text)) {
      rows.push({ id: "person-age", required: false, title: "Describe the work, not the person", text: `“${hit.word}” is about age, not the work. If it isn’t part of an equal-opportunity statement, say what the work should show instead.` });
    } else if (hit.category === "age") {
      const proto = c.description.match(PROTOTYPE_AGE);
      rows.push({ id: "age", required: true, title: "Describe the work, not the person", text: "Replace age-related wording with the skills the role needs.", ...(proto ? { from: proto[0], to: "collaborative" } : {}) });
    } else if (hit.category === "appearance") {
      rows.push({ id: "appearance", required: true, title: "Describe the work, not the person", text: `“${hit.word}” is about appearance, not the work. Say what the work should show instead.` });
    } else {
      rows.push({ id: `person-${hit.category}`, required: false, title: "Describe the work, not the person", text: `“${hit.word}” is about ${hit.what}, not the work. If it isn’t part of an equal-opportunity statement, say what the work should show instead.` });
    }
  }
  const hype = c.description.match(HYPE);
  if (hype) rows.push({ id: "hype", required: false, title: "Make the role concrete", text: "A clear role description is more useful than a label.", from: hype[0], to: "skilled" });
  const hasPayRange = c.payMin !== null && c.payMax !== null && c.payMin > 0 && c.payMax >= c.payMin;
  const partialPay = (c.payMin !== null || c.payMax !== null) && !hasPayRange;
  if (partialPay) rows.push({ id: "pay-range", required: true, title: "Check the pay range", text: "Enter both a minimum and maximum, with the maximum at least as high as the minimum." });
  else if (!hasPayRange) rows.push({ id: "pay", required: true, title: "Add a concrete pay range", text: "Give candidates a real compensation range. Placeholder amounts do not count." });
  if (!Number.isInteger(c.openings) || c.openings < 1) rows.push({ id: "openings", required: true, title: "Set the number of openings", text: "Enter a whole number of one or more openings." });
  if (!PROOF.test(c.description)) rows.push({ id: "proof", required: false, title: "Say what evidence helps", text: "Invite a sample of work that reflects the responsibilities.", to: PROOF_TEXT });
  const words = c.description.trim() ? c.description.trim().split(/\s+/).length : 0;
  if (words < MIN_DESCRIPTION_WORDS) rows.push({ id: "length", required: true, title: "Describe the work in more detail", text: `Use at least ${MIN_DESCRIPTION_WORDS} words so candidates understand the scope and expected outcomes.` });
  return rows;
}

/** The requirement findings (prototype reqFindings): every one is a must-fix. */
function requirementFindings(c: JobContent): Finding[] {
  const rs = c.requirements;
  const out: Finding[] = [];
  const kinds = rs.map((r) => r.kind);
  const weights = rs.map((r) => r.weight);
  const problem = weightsProblem(kinds, weights);
  if (problem === "own_total") {
    const ownSum = rs.reduce((a, r) => a + (r.kind === "own" ? r.weight : 0), 0);
    out.push({ id: "req-own-total", required: true, title: `Keep your own requirements to ${OWN_TOTAL_MAX}% together`, text: `They add up to ${ownSum}%. The four core requirements carry the rest.` });
  } else if (problem) {
    out.push({ id: "weights", required: true, title: "Adjust the requirement emphasis", text: "Each emphasis must be within its range, and together they must make 100%." });
  }
  if (rs.some((r) => !r.name)) out.push({ id: "req-name", required: true, title: "Name every requirement", text: "Give each requirement a short name." });
  if (rs.some((r) => r.name && !r.evidence)) out.push({ id: "req-desc", required: true, title: "Say what evidence shows each requirement", text: "Add one line on what work would show it, for example “A dashboard other people rely on”." });
  const names = rs.map((r) => wording(r.name)).filter(Boolean);
  if (new Set(names).size < names.length) out.push({ id: "req-dup", required: true, title: "Make each requirement distinct", text: "Two requirements have the same name." });
  rs.forEach((r, i) => {
    if (r.kind === "core") return;
    const hit = personWording(`${r.name} ${r.evidence}`);
    if (hit) out.push({ id: `req-person-${i}`, required: true, title: "Describe the work, not the person", text: `Requirement ${i + 1} (“${r.name || "unnamed"}”) uses “${hit.word}”, which is about ${hit.what}, not the work. Say what the work should show instead.` });
  });
  return out;
}

/** Every clarity-check finding for a draft, description first (prototype jobFindings). */
export function jobFindings(c: JobContent): Finding[] {
  return [...descriptionFindings(c), ...requirementFindings(c)];
}

/** The must-fix finding ids that block publishing; empty means the job can publish (company checks are authz's). */
export function publishProblems(c: JobContent): string[] {
  return jobFindings(c).filter((f) => f.required).map((f) => f.id);
}

// ---------- suggestions ----------

/**
 * Own-requirement suggestions (prototype `suggestions`): library requirements whose keyword rule matches the
 * description, or the common ones when none match; never a core requirement, one already on the job (by key or name)
 * or one the recruiter dismissed; at most six. Nothing is added until the recruiter chooses.
 */
export function suggestRequirements(
  description: string,
  have: readonly { name: string; evidence: string }[],
  dismissed: readonly string[],
): { fromDescription: boolean; list: LibraryRequirement[] } {
  const keys = new Set(have.map((r) => requirementKey(r.name, r.evidence)));
  const names = new Set(have.map((r) => wording(r.name)));
  const gone = new Set(dismissed);
  const fresh = (l: LibraryRequirement) => !l.core && !keys.has(requirementKey(l.name, l.evidence)) && !names.has(wording(l.name)) && !gone.has(l.key);
  const matched = REQUIREMENT_LIBRARY.filter((l) => l.match !== null && l.match.test(description) && fresh(l));
  const list = (matched.length ? matched : REQUIREMENT_LIBRARY.filter((l) => l.common && fresh(l))).slice(0, 6);
  return { fromDescription: matched.length > 0, list };
}

// ---------- the reviewer gate for own requirements (spec 6a, 8.5 C1) ----------

/**
 * The prerequisite the runtime compliance gate (8.1a, `decideEligibility`) requires of a job in a live jurisdiction:
 * every own requirement approved by an accountable reviewer. Core requirements never need review. Until OR1 records
 * reviews, no own requirement is reviewed, so a job with one is not eligible where the gate is live (S6 wires it).
 */
export const OWN_REQUIREMENTS_REVIEWED = "own_requirements_reviewed";

/** The own requirements of a job version with no review of their exact wording (keys are wording-based). */
export function unreviewedOwnRequirements(content: Pick<JobContent, "requirements">, reviewedKeys: ReadonlySet<string>): string[] {
  return content.requirements.filter((r) => r.kind === "own" && !reviewedKeys.has(r.key)).map((r) => r.key);
}
