import type { Questions } from "@typesafe-ai/sdk";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function probability(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

export function validAnswers(questions: Questions, answers: unknown): boolean {
  if (!record(answers) || Object.keys(answers).length !== Object.keys(questions).length) return false;
  return Object.entries(questions).every(([name, question]) => {
    const answer = answers[name];
    if (!record(answer) || answer.type !== question.type) return false;
    if (answer.type === "noul") return probability(answer.noul);
    if (question.type === "score") {
      const levels = question.criteria;
      const vector = answer.probabilities;
      if (!Array.isArray(levels) || !record(vector) || Object.keys(vector).length !== levels.length) return false;
      if (!levels.every((_, i) => probability(vector[String(i)]))) return false;
      const total = Object.values(vector).reduce<number>((sum, value) => sum + Number(value), 0);
      const expected = levels.reduce<number>((sum, _, index) => sum + index * Number(vector[String(index)]), 0);
      return Math.abs(total - 1) < 0.01 && typeof answer.score === "number" &&
        answer.score >= 0 && answer.score <= levels.length - 1 && Math.abs(answer.score - expected) < 0.01;
    }
    return false;
  });
}
