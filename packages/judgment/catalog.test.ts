import { ANCHOR_LEVELS, JEV_PINNED_MODEL, QUESTION_KEYS, QUESTION_SET_V1, QUESTION_SET_V1_VERSION } from "@truthboard/core";
import { expect, it } from "vitest";
import { JEV_MODEL } from "./model";
import { QUESTION_SET_VERSION, jobTextQuestions, rubricQuestions, summaryQuestions, supportQuestions } from "./questions/v1";

// JM1: the operator's Judgment model page and the server's publish check read core's copy of question set v1 and the
// pinned model. These keep that copy equal to the code that asks the questions.
it("matches core's copy of question set v1, key for key and word for word", () => {
  const anchors = Array.from({ length: ANCHOR_LEVELS }, (_, i) => `level ${i}`) as [string, string, string, string, string];
  const asked = { ...supportQuestions, ...jobTextQuestions, ...rubricQuestions(anchors), ...summaryQuestions };
  expect(Object.keys(asked).sort()).toEqual([...QUESTION_KEYS].sort());
  for (const key of QUESTION_KEYS) expect(asked[key].instructions, key).toBe(QUESTION_SET_V1[key]);
  expect(QUESTION_SET_VERSION).toBe(QUESTION_SET_V1_VERSION);
});

it("pins the same Jev model as core", () => {
  expect(JEV_MODEL).toBe(JEV_PINNED_MODEL);
});
