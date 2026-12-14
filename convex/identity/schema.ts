import { defineTable } from "convex/server";
import { v } from "convex/values";
import { identityProviderValidator } from "./adapter";

/**
 * (SC1) The identity domain's tables: who a person is (`users`) and how they sign in (`identities`, ID1). Composed into
 * `convex/schema.ts`. `identities` and `webhookEvents` are reachable only from convex/identity and convex/authz (the
 * import boundary's identity-owned set).
 */
export const identityTables = {
  // Who a person is in Truthboard. How they sign in lives in `identities` (ID1), so a provider swap never touches users.
  users: defineTable({
    role: v.union(v.literal("candidate"), v.literal("recruiter"), v.literal("operator")),
    createdAt: v.number(),
  }),

  // ID1: a sign-in identity linked to a user. Written only by convex/identity (role choice); read by the session and
  // by authz (operator grant and revoke), both by (provider, subject) through `by_provider_subject`, so one person is one
  // user however the issuer is spelled. The provider and subject come from a token Convex verified, never from input.
  identities: defineTable({
    provider: identityProviderValidator,
    subject: v.string(),
    // issuer|subject as Convex verified it at role choice. A record only: no lookup uses it (sessions and operator
    // grants use provider and subject).
    tokenIdentifier: v.string(),
    userId: v.id("users"),
    createdAt: v.number(),
  })
    .index("by_provider_subject", ["provider", "subject"])
    // C4: the candidate's own links, for their data export.
    .index("by_user", ["userId"]),

  // ID1: insert-only record of every verified identity-provider webhook event, so a replay is recognised and ignored.
  // A `user.deleted` row also signs the subject out for good; the deletion slice (S6) consumes these rows.
  webhookEvents: defineTable({
    provider: identityProviderValidator,
    eventId: v.string(),
    type: v.union(v.literal("user.deleted"), v.literal("ignored")),
    subject: v.optional(v.string()),
    occurredAt: v.number(),
    processedAt: v.number(),
  })
    .index("by_provider_event", ["provider", "eventId"])
    .index("by_provider_type_subject", ["provider", "type", "subject"]),
};
