"use node";

import type { TextGenerator } from "../../packages/judgment/ai";
import { createJudgmentClient } from "../../packages/judgment/client";
import { decideNoul } from "../../packages/judgment/noul";
import { supportRequest } from "../../packages/judgment/requests";
import { maskLinksAndEmails } from "./judgmentText";

type JudgmentClient = ReturnType<typeof createJudgmentClient>;
type GeneratorFactory = () => TextGenerator | null;
type JudgmentFactory = () => JudgmentClient | null;

// No generation SDK is installed in this slice. The interface remains injectable until the approved gateway adapter lands.
let generatorFactory: GeneratorFactory = () => null;
let judgmentFactory: JudgmentFactory = () => process.env.TYPESAFE_API_KEY ? createJudgmentClient() : null;

export function configureModelClientsForTests(factories: { generator?: GeneratorFactory; judgment?: () => unknown } | null) {
  generatorFactory = factories?.generator ?? (() => null);
  judgmentFactory = (factories?.judgment as JudgmentFactory | undefined) ?? (() => process.env.TYPESAFE_API_KEY ? createJudgmentClient() : null);
}
export function getTextGenerator() { return generatorFactory(); }
export function getJudgmentClient() { return judgmentFactory(); }

export type SupportOutcome = "supported" | "unsupported" | "masking_refused" | "unavailable";

/**
 * One support judgment. Links and emails are masked first (as in generation state); text the judgment state checker
 * still refuses is reported as masking_refused, never as unsupported, and is never sent. A provider error or an
 * incomplete answer is unavailable: neither is evidence that the excerpt fails to support the claim.
 */
export async function checkExcerptSupport(client: JudgmentClient, excerpt: string, claim: string, hiddenTerms: readonly string[] = []): Promise<SupportOutcome> {
  let request: ReturnType<typeof supportRequest>;
  try {
    request = supportRequest({ excerpt: maskLinksAndEmails(excerpt), claim: maskLinksAndEmails(claim) }, hiddenTerms);
  } catch {
    return "masking_refused";
  }
  try {
    const result = await client(request);
    if (result.status !== "complete") return "unavailable";
    return decideNoul(result.answers.excerptSupportsClaim.noul) === "yes" ? "supported" : "unsupported";
  } catch {
    return "unavailable";
  }
}
