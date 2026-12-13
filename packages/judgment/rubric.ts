import { decideNoul } from "./noul";

/** Publication still needs the independent support check and core's evaluation rules. */
export function decideRubric(input: { status: "error" } | {
  status: "complete";
  evidenceProbability: number;
  supportProbability: number;
}) {
  if (input.status === "error") return "error";
  if (decideNoul(input.evidenceProbability) !== "yes") return "no_evidence";
  if (decideNoul(input.supportProbability) !== "yes") return "no_evidence";
  return "supported";
}
