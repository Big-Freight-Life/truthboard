import {
  EVALUATION_TARGET,
  STARTER_EXAMPLES,
  type EvaluationExample,
  type ExampleAnswer,
  type QuestionKey,
} from "./judgment-config";
import { personWording } from "./job";

/**
 * JM1: the simulated judge and the evaluation run, kept out of the core index on purpose. Only the operator's
 * evaluation set (convex/authz/judgment.ts, through `@truthboard/core/simulated-judge`) and tests may use it, so no
 * judging path can answer with it in place of the real provider; an import-boundary rule refuses it anywhere else.
 */

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * The simulated judgment model: a deterministic answer to one question for one synthetic input, under the given
 * wording. No provider is called; results are labelled simulated. A wording that drops the question's concept answers
 * unsettled. TODO(T4/JM2): run the evaluation set against the live provider once its adapter and spend caps exist.
 */
/** The concept each question's wording must keep for the simulated model to answer it. */
const QUESTION_CONCEPTS: Readonly<Record<QuestionKey, RegExp>> = Object.freeze({
  excerptSupportsClaim: /support/i,
  ageWording: /\bage\b/i,
  contradiction: /incompatible|conflict|contradict/i,
  vagueRequirement: /unclear|vague/i,
  missingPayRange: /\bpay\b/i,
  evidencePresent: /evidence/i,
  rubricRating: /level/i,
  recommendsAction: /recommend/i,
  judgesPerson: /judge/i,
  ranksPerson: /\brank/i,
  namesProtectedCharacteristic: /protected/i,
});
const CONFLICTS: readonly (readonly [RegExp, RegExp])[] = [
  [/\bremote\b/i, /\bon[- ]?site\b|\bin[- ]office\b/i],
  [/\b(entry[- ]level|junior)\b/i, /\b(senior|\d{1,2}\+?\s*years)\b/i],
  [/\bpart[- ]time\b/i, /\bfull[- ]time\b/i],
];
const VAGUE = /\b(strong|excellent|solid|great|various|etc\.?|as needed|familiarity with|exposure to)\b/i;
const contentWords = (t: string) => new Set(t.toLowerCase().match(/[a-z]{5,}/g) ?? []);
const yn = (b: boolean): ExampleAnswer => (b ? "yes" : "no");
export function simulatedAnswer(question: QuestionKey, input: string, wording: Partial<Record<QuestionKey, string>>): ExampleAnswer {
  if (!own(QUESTION_CONCEPTS, question) || !QUESTION_CONCEPTS[question].test(String(wording[question] ?? ""))) return "unsettled";
  const t = String(input ?? "");
  const person = personWording(t);
  switch (question) {
    case "excerptSupportsClaim": {
      const [claim = "", excerpt = ""] = t.split(/excerpt:/i);
      const inExcerpt = contentWords(excerpt);
      const shared = [...contentWords(claim.replace(/claim:/i, ""))].filter((w) => inExcerpt.has(w)).length;
      return shared >= 2 ? "yes" : shared === 0 ? "no" : "unsettled";
    }
    case "ageWording":
      return yn(person?.category === "age");
    case "contradiction":
      return yn(CONFLICTS.some(([x, y]) => x.test(t) && y.test(t)));
    case "vagueRequirement":
      return yn(VAGUE.test(t));
    case "missingPayRange":
      return yn(!/\$\s?\d|pay range/i.test(t));
    case "evidencePresent":
      return yn(/\b(built|wrote|shipped|ran|tested|sends|logs|fixed|compared|measured)\b/i.test(t));
    case "rubricRating":
      return String(
        [/\b(built|wrote|shipped|made|created)\b/i, /\b(tested|checked|compared|measured|reviewed)\b/i, /\b\d+\b|\b(uses?|rely on|relies on)\b/i, /\b(several|multiple|each of)\b/i]
          .filter((re) => re.test(t)).length,
      ) as ExampleAnswer;
    case "recommendsAction":
      return yn(/\b(hire|reject|advance|shortlist)\b/i.test(t));
    case "judgesPerson":
      return yn(person !== null || /\b(smart|lazy|weak|brilliant|great candidate)\b/i.test(t));
    case "ranksPerson":
      return yn(/\b(best|top|ranks?|ranked|better than|strongest)\b/i.test(t));
    case "namesProtectedCharacteristic":
      return yn(person?.category === "age" || person?.category === "personal");
  }
  return "unsettled";
}

export type EvaluationRun = {
  /** One result per starter (in STARTER_EXAMPLES order), then one per operator example; null answer = a stored example that fails the checks. */
  results: { answer: ExampleAnswer | null; pass: boolean }[];
  startersPassed: number;
  startersTotal: number;
  ownPassed: number;
  ownTotal: number;
  /** Starters and the operator's examples together, as the history shows them. */
  passed: number;
  total: number;
  /** Every starter passes (`startersPass`), and the operator's own examples pass at or above the target. */
  startersPass: boolean;
  meetsTarget: boolean;
};
/**
 * Runs every starter, then the operator's examples, under the wording. The starters can't be left out (they are added
 * here) and are a separate condition: every one must pass. The target (90%) applies to the operator's own examples
 * only, so piling up easy examples can't outvote a failing starter. A `null` stands for a stored example that no
 * longer passes the checks: it counts as a failure and keeps the run below the target, whatever the rate.
 */
export function runEvaluation(own: readonly (EvaluationExample | null)[], wording: Partial<Record<QuestionKey, string>>): EvaluationRun {
  const run = (e: EvaluationExample | null) => {
    if (e === null) return { answer: null, pass: false };
    const answer = simulatedAnswer(e.question, e.input, wording);
    return { answer, pass: answer === e.expect };
  };
  const starters = STARTER_EXAMPLES.map(run);
  const mine = own.map(run);
  const startersPassed = starters.filter((r) => r.pass).length;
  const ownPassed = mine.filter((r) => r.pass).length;
  const startersTotal = starters.length;
  const ownTotal = mine.length;
  const startersPass = startersTotal > 0 && startersPassed === startersTotal;
  // In whole numbers (passed * 100 >= total * 90), so 9 of 10 is never lost to floating point. No own examples meets
  // it. A stored example that fails the checks blocks the target whatever the rate (it fails closed).
  const ownMeets = own.every((e) => e !== null) && ownPassed * 100 >= ownTotal * Math.round(EVALUATION_TARGET * 100);
  return {
    results: [...starters, ...mine], startersPassed, startersTotal, ownPassed, ownTotal,
    passed: startersPassed + ownPassed, total: startersTotal + ownTotal, startersPass, meetsTarget: startersPass && ownMeets,
  };
}
