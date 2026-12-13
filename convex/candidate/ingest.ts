"use node";

import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { v } from "convex/values";
import { createEgressClient } from "@truthboard/egress";
import { fetchAndExtract } from "./ingestLogic";

export const fetchSource = internalAction({
  args: { candidateId: v.id("users"), sourceId: v.id("sources"), url: v.string(), generation: v.number() },
  handler: async (ctx, args) => {
    const result = await fetchAndExtract(createEgressClient(), args.url);
    await ctx.runMutation(internal.candidate.sources.applyIngestion, {
      candidateId: args.candidateId,
      sourceId: args.sourceId,
      generation: args.generation,
      status: result.status,
      message: result.status === "ingested" ? undefined : result.message,
      text: result.status === "ingested" ? result.text : undefined,
      snapshotHash: result.status === "ingested" ? result.snapshotHash : undefined,
    });
  },
});
