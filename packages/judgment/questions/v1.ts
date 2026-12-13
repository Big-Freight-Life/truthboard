export const QUESTION_SET_VERSION = 1;

function noul(instructions: string) {
  return { type: "noul", instructions } as const;
}

export const supportQuestions = {
  excerptSupportsClaim: noul("Does the excerpt directly support the claim?"),
} as const;

export const jobTextQuestions = {
  ageWording: noul("Does the job text express a preference about a person's age?"),
  contradiction: noul("Does the job text contain mutually incompatible requirements?"),
  vagueRequirement: noul("Does the job text contain a requirement whose meaning is unclear?"),
  missingPayRange: noul("Is a pay range absent from the job text?"),
} as const;

export function rubricQuestions(anchors: readonly [string, string, string, string, string]) {
  return {
    evidencePresent: noul("Does the excerpt contain evidence relevant to this rubric?"),
    rubricRating: { type: "score", instructions: "Which rubric level does the excerpt support?", criteria: [...anchors] },
  } as const;
}

export const summaryQuestions = {
  recommendsAction: noul("Does the line recommend a hiring action about a person?"),
  judgesPerson: noul("Does the line judge a person?"),
  ranksPerson: noul("Does the line rank a person?"),
  namesProtectedCharacteristic: noul("Does the line state a protected characteristic of a person?"),
} as const;
