"use node";

import { createEgressClient, resolveTxt } from "@truthboard/egress";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { action } from "../_generated/server";
import { checkDomainControl } from "./domainCheckLogic";

/**
 * J1: "Check now". Begins the check as the signed-in Admin (authorized, rate-limited, inside convex/authz), looks for
 * the token through packages/egress only, and records a success through the internal step that re-checks the domain and
 * token. A click alone can never mark a domain verified: only a token egress actually found does.
 */
export const checkDomain = action({
  args: { companyId: v.id("companies") },
  handler: async (ctx, { companyId }): Promise<{ verified: boolean }> => {
    const target = await ctx.runMutation(internal.authz.companies.beginDomainCheck, { companyId, now: Date.now() });
    const fetchEgress = createEgressClient();
    const result = await checkDomainControl(
      {
        resolveTxt: (name) => resolveTxt(name, { timeoutMs: 5_000 }),
        fetchText: async (url) => {
          const response = await fetchEgress(url, { maxBytes: 4_096, timeoutMs: 5_000, maxRedirects: 0 });
          return { status: response.status, text: response.bodyText };
        },
      },
      target.domain,
      target.token,
    );
    if (!result.verified) return { verified: false };
    await ctx.runMutation(internal.authz.companies.recordDomainCheck, { companyId, domain: target.domain, token: target.token, method: result.method });
    return { verified: true };
  },
});
