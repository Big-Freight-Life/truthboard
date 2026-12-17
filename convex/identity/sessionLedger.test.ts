import { convexTest } from "convex-test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { authorize } from "../authz/index";
import { insertUser, recordSession, who } from "../authz/world.test-helper";
import schema from "../schema";
import { modules } from "../test.setup";
import { STAND_IN_ISSUER } from "./authProviders";
import { endSignInSession } from "../authz/signInSessions";

/**
 * AC1: Truthboard's own record of employer sign-in sessions (`signInSessions`). It fails closed: an employer session it
 * doesn't know, one that has ended, or a token that names no session is refused on every request.
 */
const make = () => convexTest(schema, modules);
const nowSeconds = () => Math.floor(Date.now() / 1000);
const token = (subject: string, sid?: string, sat = nowSeconds() - 5) => ({ subject, issuer: STAND_IN_ISSUER, ...(sid ? { sid, sat } : {}) });
const outcome = (promise: Promise<unknown>) => promise.then(() => "ok", (e) => String(e.data ?? e.message));
const sessions = (t: ReturnType<typeof make>) => t.run((ctx) => ctx.db.query("signInSessions").collect());
const allowed = (t: ReturnType<typeof make>, identity: object) => t.withIdentity(identity).run(async (ctx) => {
  const r = await authorize(ctx, { op: "self.account" });
  return r.allowed ? "allowed" : r.reason;
});

afterEach(() => vi.useRealTimers());

describe("an employer session Truthboard hasn't recorded", () => {
  it("is not ready: the session asks to be recorded, and every operation is refused", async () => {
    const t = make();
    await t.run((ctx) => insertUser(ctx, "sam", "recruiter"));
    const fresh = token("sam", "sess_new_device");
    expect(await t.withIdentity(fresh).query(api.identity.session.current, {})).toEqual({ state: "needs-session" });
    expect(await allowed(t, fresh)).toBe("not_authenticated");
  });

  it("is recorded by begin, with the device label from the known list, and is then ready", async () => {
    const t = make();
    const userId = await t.run((ctx) => insertUser(ctx, "sam", "recruiter"));
    const started = nowSeconds() - 30;
    const fresh = token("sam", "sess_new_device", started);
    await t.withIdentity(fresh).mutation(api.identity.session.begin, { device: "Firefox on Linux" });
    expect(await t.withIdentity(fresh).query(api.identity.session.current, {})).toEqual({ state: "ready", role: "recruiter", sessionType: "recruiter-web" });
    expect(await allowed(t, fresh)).toBe("allowed");
    const row = (await sessions(t)).find((s) => s.sessionId === "sess_new_device");
    expect(row).toMatchObject({ provider: "stand-in", userId, device: "Firefox on Linux", startedAt: started * 1000 });
    expect(row?.endedAt).toBeUndefined();
  });

  it("keeps only a label from the known list, whatever the browser sends", async () => {
    const t = make();
    await t.run((ctx) => insertUser(ctx, "sam", "recruiter"));
    const fresh = token("sam", "sess_new_device");
    await t.withIdentity(fresh).mutation(api.identity.session.begin, { device: "<img src=x onerror=alert(1)>" });
    expect((await sessions(t)).find((s) => s.sessionId === "sess_new_device")?.device).toBe("A browser");
  });

  it("begin is idempotent for a session already recorded, and records nothing twice", async () => {
    const t = make();
    await t.run((ctx) => insertUser(ctx, "sam", "recruiter"));
    const fresh = token("sam", "sess_new_device");
    await t.withIdentity(fresh).mutation(api.identity.session.begin, { device: "Chrome on macOS" });
    await t.withIdentity(fresh).mutation(api.identity.session.begin, { device: "Chrome on macOS" });
    expect((await sessions(t)).filter((s) => s.sessionId === "sess_new_device")).toHaveLength(1);
  });

  it("refuses begin for anyone signed out, a candidate, and a token that names no session", async () => {
    const t = make();
    await t.run(async (ctx) => {
      await insertUser(ctx, "sam", "recruiter");
      await insertUser(ctx, "cara", "candidate");
    });
    expect(await outcome(t.mutation(api.identity.session.begin, { device: "Chrome on macOS" }))).toBe("not_authenticated");
    expect(await outcome(t.withIdentity(token("sam")).mutation(api.identity.session.begin, { device: "Chrome on macOS" }))).toBe("not_authenticated");
    expect(await outcome(t.withIdentity(token("cara", "sess_cara")).mutation(api.identity.session.begin, { device: "Chrome on macOS" }))).toBe("not_an_employer_session");
    expect(await sessions(t)).toHaveLength(1);
  });
});

describe("fails closed", () => {
  it("a token with no session id or start time is signed out, never registerable", async () => {
    const t = make();
    await t.run((ctx) => insertUser(ctx, "sam", "recruiter"));
    for (const identity of [token("sam"), { subject: "sam", issuer: STAND_IN_ISSUER, sid: "sess_sam" }, { subject: "sam", issuer: STAND_IN_ISSUER, sid: "bad id", sat: nowSeconds() }]) {
      expect(await t.withIdentity(identity).query(api.identity.session.current, {}), JSON.stringify(identity)).toEqual({ state: "anonymous" });
      expect(await allowed(t, identity)).toBe("not_authenticated");
    }
  });

  it("an ended session is signed out and can't be recorded again", async () => {
    const t = make();
    await t.run(async (ctx) => {
      const id = await insertUser(ctx, "sam", "recruiter");
      const row = (await ctx.db.query("signInSessions").collect()).find((s) => s.userId === id)!;
      await ctx.db.patch(row._id, { endedAt: Date.now(), endedReason: "signed_out" });
    });
    expect(await t.withIdentity(who("sam")).query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
    expect(await allowed(t, who("sam"))).toBe("not_authenticated");
    expect(await outcome(t.withIdentity(who("sam")).mutation(api.identity.session.begin, { device: "Chrome on macOS" }))).toBe("not_authenticated");
  });

  it("a session id recorded for another person is refused, not borrowed", async () => {
    const t = make();
    await t.run(async (ctx) => {
      await insertUser(ctx, "sam", "recruiter");
      const ana = await insertUser(ctx, "ana", "recruiter");
      // Ana's row claims Sam's session id.
      const own = (await ctx.db.query("signInSessions").collect()).find((s) => s.userId === ana)!;
      await ctx.db.patch(own._id, { sessionId: "sess_shared" });
    });
    expect(await allowed(t, token("sam", "sess_shared"))).toBe("not_authenticated");
    expect(await t.withIdentity(token("sam", "sess_shared")).query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
  });

  it("candidates and operators keep signing in as before: the ledger is for employer accounts", async () => {
    const t = make();
    await t.run(async (ctx) => {
      await insertUser(ctx, "cara", "candidate");
      await insertUser(ctx, "olga", "operator");
    });
    expect(await t.withIdentity(token("cara")).query(api.identity.session.current, {})).toEqual({ state: "ready", role: "candidate", sessionType: "candidate-web" });
    expect(await t.withIdentity(token("olga")).query(api.identity.session.current, {})).toEqual({ state: "ready", role: "operator", sessionType: "operator-web" });
  });
});

describe("choosing the employer role records the session", () => {
  it("records the session that chose the role, so the new account is ready at once", async () => {
    const t = make();
    const fresh = token("newbie", "sess_newbie");
    await t.withIdentity(fresh).mutation(api.identity.session.chooseRole, { role: "recruiter" });
    expect(await t.withIdentity(fresh).query(api.identity.session.current, {})).toEqual({ state: "ready", role: "recruiter", sessionType: "recruiter-web" });
    expect((await sessions(t)).map((s) => s.sessionId)).toEqual(["sess_newbie"]);
  });
});

describe("signing out", () => {
  it("ends this session in Truthboard at once, so the same token is refused on its next request", async () => {
    const t = make();
    let userId: Id<"users"> | null = null;
    await t.run(async (ctx) => {
      userId = await insertUser(ctx, "sam", "recruiter");
      await recordSession(ctx, "other", userId);
    });
    await t.withIdentity(who("sam")).mutation(api.identity.session.signOut, {});
    expect(await t.withIdentity(who("sam")).query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
    const rows = await sessions(t);
    expect(rows.find((s) => s.sessionId === "sess_sam")).toMatchObject({ endedReason: "signed_out" });
    // Only this session: the person's other session goes on.
    expect(rows.find((s) => s.sessionId === "sess_other")?.endedAt).toBeUndefined();
  });

  it("is harmless when signed out already", async () => {
    const t = make();
    expect(await outcome(t.mutation(api.identity.session.signOut, {}))).toBe("ok");
  });
});

describe("ending a session", () => {
  it("leaves one that has already ended as it was, and says nothing changed", async () => {
    const t = make();
    await t.run((ctx) => insertUser(ctx, "sam", "recruiter"));
    const fresh = token("sam", "sess_twice");
    await t.withIdentity(fresh).mutation(api.identity.session.begin, { device: "Firefox on Linux" });
    const first = await t.run(async (ctx) => endSignInSession(ctx, (await ctx.db.query("signInSessions").first())!, "signed_out"));
    const ended = (await sessions(t))[0]!;
    const second = await t.run(async (ctx) => endSignInSession(ctx, (await ctx.db.query("signInSessions").first())!, "signed_out_others"));
    expect([first, second]).toEqual([true, false]);
    expect((await sessions(t))[0]).toMatchObject({ endedAt: ended.endedAt, endedReason: "signed_out" });
  });
});
