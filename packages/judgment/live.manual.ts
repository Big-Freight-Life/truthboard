import { it } from "vitest";

import { createJudgmentClient } from "./client";
import { supportRequest } from "./requests";

if (process.env.TRUTHBOARD_JEV_LIVE !== "1" || process.env.CI || !process.env.TYPESAFE_API_KEY) {
  throw new Error("The synthetic Jev smoke check requires explicit local opt-in");
}

it("evaluates synthetic evidence", async () => {
  const evaluate = createJudgmentClient();
  const result = await evaluate(supportRequest({ excerpt: "Added regression tests.", claim: "Added tests." }, []));
  if (result.status !== "complete" || result.answers.excerptSupportsClaim?.type !== "noul") {
    throw new Error("Synthetic Jev smoke check failed");
  }
});
