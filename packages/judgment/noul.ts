export type NoulDecision = "yes" | "no" | "unsettled";

export function decideNoul(probability: number): NoulDecision {
  if (!Number.isFinite(probability) || probability < 0 || probability > 1) {
    throw new RangeError("Invalid Noul probability");
  }
  if (probability > 0.7) return "yes";
  if (probability < 0.3) return "no";
  return "unsettled";
}
