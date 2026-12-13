import { expect, it } from "vitest";
import { decideRubric } from "./rubric";
import { validAnswers } from "./answers";
import { rubricQuestions } from "./questions/v1";

it("requires settled evidence and support before allowing a score", () => {
  expect(decideRubric({ status: "error" })).toBe("error");
  for (const [evidenceProbability, supportProbability] of [[0.1, 0.9], [0.5, 0.9], [0.9, 0.5], [0.9, 0.1]] as const) {
    expect(decideRubric({ status: "complete", evidenceProbability, supportProbability })).toBe("no_evidence");
  }
  expect(decideRubric({ status: "complete", evidenceProbability: 0.9, supportProbability: 0.9 })).toBe("supported");
});

it("rejects a score inconsistent with its probability vector", () => {
  const questions = rubricQuestions(["a", "b", "c", "d", "e"]);
  const answers = {
    evidencePresent: { type: "noul", noul: 0.9 },
    rubricRating: { type: "score", score: 4, probabilities: { 0: 0.5, 1: 0.5, 2: 0, 3: 0, 4: 0 } },
  };
  expect(validAnswers(questions, answers)).toBe(false);
  expect(validAnswers(questions, { ...answers, rubricRating: { ...answers.rubricRating, score: 0.5 } })).toBe(true);
});
