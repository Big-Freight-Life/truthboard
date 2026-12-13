import { expect, it } from "vitest";
import { createEgressClient } from "@truthboard/egress";
import { createJudgmentClientForTransport, createJudgmentTransport } from "./client";
import { decideNoul } from "./noul";
import { JEV_MODEL } from "./model";
import { supportRequest } from "./requests";
import { supportState } from "./state";

const request = supportRequest({ excerpt: "Added regression tests.", claim: "Added tests." }, []);
const fixture = {
  model: JEV_MODEL,
  answers: { excerptSupportsClaim: { type: "noul", noul: 0.86 } },
  usage: { input_tokens: 50, output_tokens: 4 },
};

it("evaluates a synthetic fixture through the SDK and the egress boundary", async () => {
  let payload: unknown;
  const egress = createEgressClient({
    resolve: async (host) => {
      expect(host).toBe("api.typesafe.ai");
      return ["93.184.216.34"];
    },
    send: async (_url, _ip, _signal, post) => {
      payload = JSON.parse(new TextDecoder().decode(post?.body));
      return { status: 200, headers: { "content-type": "application/json" }, body: [new TextEncoder().encode(JSON.stringify(fixture))], cancel() {} };
    },
  });
  const evaluate = createJudgmentClientForTransport(createJudgmentTransport(egress), "offline-fixture");
  const result = await evaluate(request);
  expect(payload).toMatchObject({ ...request, model: JEV_MODEL });
  expect(result).toMatchObject({ status: "complete", model: JEV_MODEL, questionSetVersion: 1 });
  if (result.status === "complete") expect(decideNoul(result.answers.excerptSupportsClaim.noul)).toBe("yes");
});

it("keeps errors distinct from negative judgments", async () => {
  const evaluate = createJudgmentClientForTransport(async () => new Response("bad request", { status: 400 }), "offline-fixture");
  await expect(evaluate(request)).resolves.toEqual({ status: "error" });
  expect(decideNoul(0.3)).toBe("unsettled");
  expect(decideNoul(0.7)).toBe("unsettled");
});

it("projects state to named fields and refuses URLs and hidden terms", () => {
  const input = { excerpt: "Added tests.", claim: "Added tests.", identity: "Synthetic Person", sourceUrl: "https://example.org" };
  expect(supportState(input, ["Synthetic Person"])).toEqual({ excerpt: input.excerpt, claim: input.claim });
  expect(() => supportState({ ...input, excerpt: input.sourceUrl }, [])).toThrow();
  expect(() => supportState({ ...input, claim: input.identity }, ["Synthetic Person"])).toThrow();
});

it.each([{}, { excerptSupportsClaim: { type: "score" } }, {
  excerptSupportsClaim: { type: "noul", noul: 2 },
}])("rejects malformed answers", async (answers) => {
  const evaluate = createJudgmentClientForTransport(async () => Response.json({ ...fixture, answers }), "offline-fixture");
  await expect(evaluate(request)).resolves.toEqual({ status: "error" });
});

it("rejects arbitrary request objects before transport", async () => {
  let calls = 0;
  const evaluate = createJudgmentClientForTransport(async () => { calls++; return Response.json(fixture); }, "offline-fixture");
  await expect(evaluate({ ...request, state: { sourceUrl: "https://example.org" } })).resolves.toEqual({ status: "error" });
  expect(calls).toBe(0);
});

it("refuses a redirect from the fixed vendor endpoint", async () => {
  let sends = 0;
  const egress = createEgressClient({
    resolve: async () => ["93.184.216.34"],
    send: async (url, _ip, _signal, post) => {
      sends++;
      expect(url.href).toBe("https://api.typesafe.ai/v1/systemone");
      expect(post?.headers.authorization).toBe("Bearer offline-fixture");
      return { status: 302, headers: { location: "https://elsewhere.example" }, body: [], cancel() {} };
    },
  });
  const transport = createJudgmentTransport(egress);
  await expect(transport("https://api.typesafe.ai/v1/systemone", {
    method: "POST", headers: { authorization: "Bearer offline-fixture" }, body: "{}",
  })).rejects.toMatchObject({ code: "too_many_redirects" });
  expect(sends).toBe(1);
});

it("refuses an obfuscated hidden term", () => {
  expect(() => supportRequest({ excerpt: "Syn\u200bthetic Person", claim: "Added tests." }, ["Synthetic Person"])).toThrow();
});

it("rejects POST targets outside the fixed vendor endpoint before DNS", async () => {
  const egress = createEgressClient({
    resolve: async () => { throw new Error("DNS must not run"); },
    send: async () => { throw new Error("transport must not run"); },
  });
  for (const host of ["example.org", "api.typesafe.ai"]) {
    await expect(egress(`https://${host}/other`, {
      allowedHosts: [host], post: { headers: {}, body: new Uint8Array() },
    })).rejects.toMatchObject({ code: "invalid_options" });
  }
});
