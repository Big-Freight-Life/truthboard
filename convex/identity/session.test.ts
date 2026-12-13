import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { api } from "../_generated/api";
import schema from "../schema";
import { modules } from "../test.setup";

const make = () => convexTest(schema, modules);
const alice = { subject: "user_alice", issuer: "https://issuer.test" };
const bob = { subject: "user_bob", issuer: "https://issuer.test" };

describe("session state", () => {
  it("is anonymous without a verified identity", async () => {
    const t = make();
    expect(await t.query(api.identity.session.current, {})).toEqual({ state: "anonymous" });
  });

  it("asks a new signed-in user to choose a role", async () => {
    const t = make();
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
  });

  it("derives role and session type from the database after the choice", async () => {
    const t = make();
    const as = t.withIdentity(alice);
    await as.mutation(api.identity.session.chooseRole, { role: "recruiter" });
    expect(await as.query(api.identity.session.current, {})).toEqual({
      state: "ready", role: "recruiter", sessionType: "recruiter-web",
    });
  });
});

describe("role choice cannot be repeated or escalated", () => {
  it("refuses a second choice, including a different role", async () => {
    const t = make();
    const as = t.withIdentity(alice);
    await as.mutation(api.identity.session.chooseRole, { role: "candidate" });
    await expect(as.mutation(api.identity.session.chooseRole, { role: "candidate" })).rejects.toThrow(/role_already_set/);
    await expect(as.mutation(api.identity.session.chooseRole, { role: "recruiter" })).rejects.toThrow(/role_already_set/);
    expect(await as.query(api.identity.session.current, {})).toMatchObject({ role: "candidate" });
  });

  it("has no self-service path to operator", async () => {
    const t = make();
    // @ts-expect-error operator is not an accepted argument value
    await expect(t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "operator" })).rejects.toThrow();
    expect(await t.withIdentity(alice).query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
  });

  it("requires a verified identity to choose", async () => {
    const t = make();
    await expect(t.mutation(api.identity.session.chooseRole, { role: "candidate" })).rejects.toThrow(/not_authenticated/);
  });

  it("keeps two users independent", async () => {
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    expect(await t.withIdentity(bob).query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
  });
});

describe("browser-supplied claims are never trusted", () => {
  it("ignores a role or session type claim carried by the token", async () => {
    const t = make();
    const forged = t.withIdentity({ ...alice, role: "operator", sessionType: "operator-web" });
    expect(await forged.query(api.identity.session.current, {})).toEqual({ state: "needs-role" });
    await forged.mutation(api.identity.session.chooseRole, { role: "candidate" });
    expect(await forged.query(api.identity.session.current, {})).toEqual({
      state: "ready", role: "candidate", sessionType: "candidate-web",
    });
  });

  it("ignores role and sessionType arguments on the session query", async () => {
    const t = make();
    await t.withIdentity(alice).mutation(api.identity.session.chooseRole, { role: "candidate" });
    // @ts-expect-error the query accepts no arguments
    const result = await t.withIdentity(alice).query(api.identity.session.current, { role: "operator", sessionType: "operator-web" }).catch((e: unknown) => e);
    expect(result).not.toMatchObject({ role: "operator" });
  });
});
