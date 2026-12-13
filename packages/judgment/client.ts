import { TypeSafeClient, type Questions, type SystemOneRequest, type TypeSafeClientConfig } from "@typesafe-ai/sdk";
import { createEgressClient } from "@truthboard/egress";
import { JEV_MODEL } from "./model";
import { QUESTION_SET_VERSION } from "./questions/v1";

import { validAnswers } from "./answers";
import { isJudgmentRequest } from "./requests";

const API_HOST = "api.typesafe.ai";
const BASE_URL = `https://${API_HOST}`;

export function createJudgmentTransport(egress = createEgressClient()): NonNullable<TypeSafeClientConfig["fetch"]> {
  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    if (url.href !== `${BASE_URL}/v1/systemone` || request.method !== "POST") {
      throw new Error("Unexpected judgment API request");
    }
    const response = await egress(url.href, {
      allowedHosts: [API_HOST],
      signal: request.signal,
      post: {
        body: new Uint8Array(await request.arrayBuffer()),
        headers: Object.fromEntries([...request.headers].filter(([name]) =>
          ["accept", "authorization", "content-type", "typesafe-danger-zone-images"].includes(name))),
      },
    });
    const headers = new Headers();
    for (const [name, value] of Object.entries(response.headers)) {
      for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
        headers.append(name, item);
      }
    }
    const empty = [204, 205, 304].includes(response.status);
    return new Response(empty ? null : new Uint8Array(response.body), { status: response.status, headers });
  };
}

export function createJudgmentClientForTransport(transport = createJudgmentTransport(), testApiKey?: string) {
  const client = new TypeSafeClient({
    apiKey: testApiKey,
    baseURL: BASE_URL,
    defaultModel: JEV_MODEL,
    logLevel: "off",
    fetch: transport,
    compression: false,
  });
  return async function evaluate<const Q extends Questions>(request: Omit<SystemOneRequest<Q>, "model">) {
    if (!isJudgmentRequest(request)) return { status: "error" } as const;
    try {
      const result = await client.systemOne({
        state: request.state,
        questions: request.questions,
        assets: request.assets,
        model: JEV_MODEL,
      }, { headers: request.assets ? { "TypeSafe-Danger-Zone-Images": "true" } : undefined });
      if (result.model !== JEV_MODEL || !validAnswers(request.questions, result.answers)) return { status: "error" } as const;
      return { status: "complete", model: JEV_MODEL, questionSetVersion: QUESTION_SET_VERSION, answers: result.answers, usage: result.usage } as const;
    } catch {
      return { status: "error" } as const;
    }
  };
}

export function createJudgmentClient() {
  return createJudgmentClientForTransport();
}
