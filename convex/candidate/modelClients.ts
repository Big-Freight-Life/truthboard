"use node";

import type { TextGenerator } from "../../packages/judgment/ai";
import { createJudgmentClient } from "../../packages/judgment/client";
import { decideNoul } from "../../packages/judgment/noul";
import { supportRequest } from "../../packages/judgment/requests";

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

export async function checkExcerptSupport(client: JudgmentClient, excerpt: string, claim: string): Promise<boolean> {
  try {
    const request = supportRequest({ excerpt, claim }, []);
    const result = await client(request);
    return result.status === "complete" && decideNoul(result.answers.excerptSupportsClaim.noul) === "yes";
  } catch {
    return false;
  }
}
