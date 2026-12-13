import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, internalMutation } from "../_generated/server";
import { identityProviderValidator as provider } from "./adapter";
import { identityAdapterFor } from "./adapterFor";

type Outcome = { outcome: "recorded" | "ignored" | "duplicate" | "rejected" };

/**
 * Receives one identity-provider webhook delivery. Internal only: no browser can call it, and no public HTTP route
 * reaches it yet (where the real provider's deliveries land is decided in F1). The adapter verifies the signature and
 * timestamp before anything in the body is read; an unverifiable delivery records nothing.
 */
export const receive = internalAction({
  args: { provider, body: v.string(), headers: v.record(v.string(), v.string()) },
  handler: async (ctx, { provider, body, headers }): Promise<Outcome> => {
    const adapter = identityAdapterFor(provider, process.env);
    const lowerCased = Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));
    const event = await adapter.webhooks.verify({ body, headers: lowerCased }, Date.now());
    if (!event) return { outcome: "rejected" };
    return await ctx.runMutation(internal.identity.webhooks.record, {
      provider,
      eventId: event.eventId,
      type: event.type,
      subject: event.type === "user.deleted" ? event.subject : undefined,
      occurredAt: event.occurredAt,
    });
  },
});

/**
 * Records a verified event exactly once per provider and event id; a replay is reported as a duplicate and changes
 * nothing. The check and the insert are one transaction, so concurrent deliveries of the same event record it once.
 * A `user.deleted` row signs the subject out for good (see `resolveSession`) and is what the deletion slice (S6) will
 * act on; nothing is deleted here.
 */
export const record = internalMutation({
  args: {
    provider,
    eventId: v.string(),
    type: v.union(v.literal("user.deleted"), v.literal("ignored")),
    subject: v.optional(v.string()),
    occurredAt: v.number(),
  },
  handler: async (ctx, event): Promise<Outcome> => {
    const seen = await ctx.db
      .query("webhookEvents")
      .withIndex("by_provider_event", (q) => q.eq("provider", event.provider).eq("eventId", event.eventId))
      .first();
    if (seen) return { outcome: "duplicate" };
    if (event.type === "user.deleted" && !event.subject) throw new Error("A user.deleted event needs a subject.");
    await ctx.db.insert("webhookEvents", {
      provider: event.provider,
      eventId: event.eventId,
      type: event.type,
      subject: event.type === "user.deleted" ? event.subject : undefined,
      occurredAt: event.occurredAt,
      processedAt: Date.now(),
    });
    return { outcome: event.type === "user.deleted" ? "recorded" : "ignored" };
  },
});
