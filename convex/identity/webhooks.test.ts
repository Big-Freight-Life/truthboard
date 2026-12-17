import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";
import { STAND_IN_ISSUER } from "./authProviders";
import { receive as receiveFunction, record } from "./webhooks";

// Test-only Svix-format secrets: `whsec_` and the base64 of fixed bytes.
const SECRET = `whsec_${Buffer.alloc(32, 7).toString("base64")}`;
const OTHER_SECRET = `whsec_${Buffer.alloc(32, 9).toString("base64")}`;
// (AC1) Each names a sign-in session, as the provider's tokens do; choosing the employer role records it.
const alice = { subject: "user_alice", issuer: STAND_IN_ISSUER, sid: "sess_alice", sat: Math.floor(Date.now() / 1000) - 1 };
const bob = { subject: "user_bob", issuer: STAND_IN_ISSUER, sid: "sess_bob", sat: Math.floor(Date.now() / 1000) - 1 };

beforeEach(() => vi.stubEnv("TRUTHBOARD_STAND_IN_WEBHOOK_SECRET", SECRET));
afterEach(() => vi.unstubAllEnvs());

async function signed(body: string, eventId: string, secret = SECRET, at = Math.floor(Date.now() / 1000)) {
  const raw = new Uint8Array(Buffer.from(secret.slice("whsec_".length), "base64"));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${eventId}.${at}.${body}`));
  const signature = Buffer.from(new Uint8Array(mac)).toString("base64");
  return { body, headers: { "webhook-id": eventId, "webhook-timestamp": String(at), "webhook-signature": `v1,${signature}` } };
}
const userDeleted = (subject: string) => JSON.stringify({ type: "user.deleted", data: { id: subject } });
const receive = (t: ReturnType<typeof convexTest>, delivery: { body: string; headers: Record<string, string> }) =>
  t.action(internal.identity.webhooks.receive, { provider: "stand-in", ...delivery });
const events = (t: ReturnType<typeof convexTest>) => t.run((ctx) => ctx.db.query("webhookEvents").collect());

describe("user-deleted webhook", () => {
  it("is internal only: registered as internal functions and absent from the public api type", () => {
    // Convex itself refuses a client call to an internal function; convex-test does not model that for actions.
    for (const fn of [receiveFunction, record]) {
      expect(fn.isInternal).toBe(true);
      expect((fn as { isPublic?: boolean }).isPublic).toBeUndefined();
    }
    // @ts-expect-error webhooks are internal-only, so they are absent from the public api type
    expect(api.identity.webhooks.receive).toBeDefined(); // the api proxy answers any path at runtime; the type is the check
  });

  it("records a verified deletion and from then on the subject's session is signed out and cannot re-register", async () => {
    const t = convexTest(schema, modules);
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    expect(await receive(t, await signed(userDeleted("user_alice"), "evt_1"))).toEqual({ outcome: "recorded" });
    expect(await events(t)).toEqual([expect.objectContaining({ provider: "stand-in", eventId: "evt_1", type: "user.deleted", subject: "user_alice" })]);
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
    await expect(t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "recruiter" })).rejects.toThrow(/not_authenticated/);
  });

  it("does not delete or change any data: the deletion path itself belongs to the deletion slice", async () => {
    const t = convexTest(schema, modules);
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    const before = await t.run(async (ctx) => ({ users: await ctx.db.query("users").collect(), links: await ctx.db.query("identities").collect() }));
    await receive(t, await signed(userDeleted("user_alice"), "evt_1"));
    const after = await t.run(async (ctx) => ({ users: await ctx.db.query("users").collect(), links: await ctx.db.query("identities").collect() }));
    expect(after).toEqual(before);
  });

  it("blocks a deleted subject that never chose a role from registering later", async () => {
    const t = convexTest(schema, modules);
    await receive(t, await signed(userDeleted("user_alice"), "evt_1"));
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
    await expect(t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" })).rejects.toThrow(/not_authenticated/);
  });

  it("leaves every other subject signed in", async () => {
    const t = convexTest(schema, modules);
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    await t.withIdentity(bob).mutation(api.identity.session.chooseRole, { role: "recruiter" });
    await receive(t, await signed(userDeleted("user_alice"), "evt_1"));
    expect(await t.withIdentity(bob).query(api.identity.session.current, {})).toMatchObject({ state: "ready", role: "recruiter" });
  });

  it("ignores a replayed event: the same event id is recorded once", async () => {
    const t = convexTest(schema, modules);
    const delivery = await signed(userDeleted("user_alice"), "evt_1");
    expect(await receive(t, delivery)).toEqual({ outcome: "recorded" });
    expect(await receive(t, delivery)).toEqual({ outcome: "duplicate" });
    expect(await receive(t, await signed(userDeleted("user_bob"), "evt_1"))).toEqual({ outcome: "duplicate" });
    expect(await events(t)).toHaveLength(1);
    expect(await t.withIdentity(bob).query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
    expect(await receive(t, await signed(userDeleted("user_bob"), "evt_2"))).toEqual({ outcome: "recorded" });
    expect(await events(t)).toHaveLength(2);
  });

  it("records other verified event types as ignored, so they are acknowledged once and change nothing", async () => {
    const t = convexTest(schema, modules);
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    const delivery = await signed(JSON.stringify({ type: "user.updated", data: { id: "user_alice" } }), "evt_2");
    expect(await receive(t, delivery)).toEqual({ outcome: "ignored" });
    expect(await receive(t, delivery)).toEqual({ outcome: "duplicate" });
    expect(await events(t)).toEqual([expect.objectContaining({ eventId: "evt_2", type: "ignored" })]);
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toMatchObject({ state: "ready" });
  });

  it("rejects an unverifiable delivery and records nothing", async () => {
    const t = convexTest(schema, modules);
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    const forged = await signed(userDeleted("user_alice"), "evt_1", OTHER_SECRET);
    expect(await receive(t, forged)).toEqual({ outcome: "rejected" });
    const stale = await signed(userDeleted("user_alice"), "evt_1", SECRET, Math.floor(Date.now() / 1000) - 3600);
    expect(await receive(t, stale)).toEqual({ outcome: "rejected" });
    expect(await events(t)).toEqual([]);
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toMatchObject({ state: "ready" });
  });

  it("verifies nothing when no stand-in signing value is configured", async () => {
    const t = convexTest(schema, modules);
    vi.stubEnv("TRUTHBOARD_STAND_IN_WEBHOOK_SECRET", "");
    expect(await receive(t, await signed(userDeleted("user_alice"), "evt_1"))).toEqual({ outcome: "rejected" });
    expect(await events(t)).toEqual([]);
  });

  it("refuses stand-in deliveries when the deployment does not allow the stand-in", async () => {
    const t = convexTest(schema, modules);
    vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "https://clerk.truthboard.example");
    await expect(receive(t, await signed(userDeleted("user_alice"), "evt_1"))).rejects.toThrow(/stand-in/i);
    expect(await events(t)).toEqual([]);
  });

  it("has no real provider adapter until the final phase", async () => {
    const t = convexTest(schema, modules);
    await expect(t.action(internal.identity.webhooks.receive, { provider: "clerk", ...(await signed(userDeleted("user_alice"), "evt_1")) })).rejects.toThrow(/F1/);
    expect(await events(t)).toEqual([]);
  });
});
