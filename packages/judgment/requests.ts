import type { Questions, SystemOneRequest } from "@typesafe-ai/sdk";
import { supportQuestions, jobTextQuestions, summaryQuestions, rubricQuestions } from "./questions/v1";
import { supportState, jobTextState, summaryState, rubricState } from "./state";

const approved = new WeakSet<object>();
type Request<Q extends Questions> = Omit<SystemOneRequest<Q>, "model">;

function freeze(value: object) {
  for (const child of Object.values(value)) {
    if (child && typeof child === "object" && !Object.isFrozen(child)) freeze(child);
  }
  Object.freeze(value);
}

function build<const Q extends Questions>(request: Request<Q>): Request<Q> {
  const result = structuredClone(request);
  freeze(result);
  approved.add(result);
  return result;
}

export function isJudgmentRequest(value: object) { return approved.has(value); }

export function supportRequest(input: Parameters<typeof supportState>[0], hiddenTerms: readonly string[]) {
  return build({ state: supportState(input, hiddenTerms), questions: supportQuestions });
}
export function jobTextRequest(input: Parameters<typeof jobTextState>[0], hiddenTerms: readonly string[]) {
  return build({ state: jobTextState(input, hiddenTerms), questions: jobTextQuestions });
}
export function summaryRequest(input: Parameters<typeof summaryState>[0], hiddenTerms: readonly string[]) {
  return build({ state: summaryState(input, hiddenTerms), questions: summaryQuestions });
}
export function rubricRequest(input: Parameters<typeof rubricState>[0], anchors: Parameters<typeof rubricQuestions>[0], hiddenTerms: readonly string[]) {
  const checkedAnchors = anchors.map(excerpt => rubricState({ excerpt }, hiddenTerms).excerpt) as unknown as typeof anchors;
  return build({ state: rubricState(input, hiddenTerms), questions: rubricQuestions(checkedAnchors) });
}
