import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
  STAND_IN_APPLICATION_ID,
  STAND_IN_COOKIE,
  STAND_IN_ISSUER,
  STAND_IN_MARKER,
  handleStandIn,
  isStandInEnabled,
} from "./stand-in";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const privateJwk = JSON.stringify({ ...privateKey.export({ format: "jwk" }), kid: "stand-in-1" });
const publicJwk = publicKey.export({ format: "jwk" });
const ENABLED = { NODE_ENV: "test", E2E_TEST_MODE: "1", TRUTHBOARD_STAND_IN_PRIVATE_JWK: privateJwk } as const;

const post = (body: unknown, extra: Record<string, string> = {}) =>
  new Request("http://localhost/api/test-session", {
    method: "POST",
    headers: { "content-type": "application/json", ...extra },
    body: JSON.stringify(body),
  });

const decode = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
const cookieToken = (response: Response) => /tb_stand_in=([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1] ?? "";

describe("isStandInEnabled", () => {
  test("is on only for E2E_TEST_MODE=1 outside production", () => {
    expect(isStandInEnabled({ NODE_ENV: "test", E2E_TEST_MODE: "1" })).toBe(true);
    expect(isStandInEnabled({ NODE_ENV: "development", E2E_TEST_MODE: "1" })).toBe(true);
    expect(isStandInEnabled({ NODE_ENV: "test" })).toBe(false);
    expect(isStandInEnabled({ NODE_ENV: "test", E2E_TEST_MODE: "true" })).toBe(false);
    expect(isStandInEnabled({ NODE_ENV: "production", E2E_TEST_MODE: "1" })).toBe(false);
  });

  test("is refused whenever a live Clerk key is present", () => {
    for (const key of ["CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"]) {
      const value = key === "CLERK_SECRET_KEY" ? "sk_live_x" : "pk_live_x";
      expect(isStandInEnabled({ NODE_ENV: "test", E2E_TEST_MODE: "1", [key]: value })).toBe(false);
    }
    expect(isStandInEnabled({ NODE_ENV: "test", E2E_TEST_MODE: "1", CLERK_SECRET_KEY: "sk_test_x" })).toBe(true);
  });
});

describe("handleStandIn sign-in", () => {
  test("mints an ES256 token that verifies with the public key and carries only identity claims", async () => {
    const response = await handleStandIn(post({ subject: "candidate-1" }), ENABLED);
    expect(response.status).toBe(200);
    const [header, payload, signature] = cookieToken(response).split(".");
    expect(decode(header)).toMatchObject({ alg: "ES256", typ: "JWT", kid: "stand-in-1" });
    const claims = decode(payload);
    expect(claims).toMatchObject({ iss: STAND_IN_ISSUER, aud: STAND_IN_APPLICATION_ID, sub: "candidate-1" });
    expect(Object.keys(claims).sort()).toEqual(["aud", "exp", "iat", "iss", "sub"]);
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(3600);
    const ok = verify("sha256", Buffer.from(`${header}.${payload}`), { key: createPublicKey({ key: publicJwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
    expect(ok).toBe(true);
  });

  test("never puts a role or session type in the token, whatever the request says", async () => {
    const response = await handleStandIn(post({ subject: "x1", role: "operator", sessionType: "operator-web", isAdmin: true }), ENABLED);
    const claims = decode(cookieToken(response).split(".")[1]);
    expect(JSON.stringify(claims)).not.toMatch(/operator|role|admin|sessionType/i);
  });

  test("sets an HttpOnly, SameSite=Strict, path-scoped cookie", async () => {
    const cookie = (await handleStandIn(post({ subject: "candidate-1" }), ENABLED)).headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${STAND_IN_COOKIE}=`);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\//i);
  });

  test("rejects bad subjects", async () => {
    for (const subject of ["", "A B", "a".repeat(65), 5, undefined, "../x"]) {
      expect((await handleStandIn(post({ subject }), ENABLED)).status, String(subject)).toBe(400);
    }
  });

  test("returns 404 with no cookie when disabled", async () => {
    for (const env of [{ NODE_ENV: "production", E2E_TEST_MODE: "1", TRUTHBOARD_STAND_IN_PRIVATE_JWK: privateJwk }, { NODE_ENV: "test", TRUTHBOARD_STAND_IN_PRIVATE_JWK: privateJwk }]) {
      const response = await handleStandIn(post({ subject: "candidate-1" }), env);
      expect(response.status).toBe(404);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
  });

  test("refuses cross-site requests", async () => {
    const response = await handleStandIn(post({ subject: "candidate-1" }, { "sec-fetch-site": "cross-site" }), ENABLED);
    expect(response.status).toBe(403);
  });

  test("fails closed when no private key is configured", async () => {
    const response = await handleStandIn(post({ subject: "candidate-1" }), { NODE_ENV: "test", E2E_TEST_MODE: "1" });
    expect(response.status).toBe(500);
  });
});

describe("handleStandIn token and sign-out", () => {
  test("GET returns the cookie's token for the browser Convex client, null without one", async () => {
    const withCookie = new Request("http://localhost/api/test-session", { headers: { cookie: `${STAND_IN_COOKIE}=abc.def.ghi` } });
    expect(await (await handleStandIn(withCookie, ENABLED)).json()).toEqual({ token: "abc.def.ghi" });
    expect(await (await handleStandIn(new Request("http://localhost/api/test-session"), ENABLED)).json()).toEqual({ token: null });
  });

  test("DELETE clears the cookie", async () => {
    const response = await handleStandIn(new Request("http://localhost/api/test-session", { method: "DELETE" }), ENABLED);
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
  });
});

test("the marker string is the one the leak check scans for", () => {
  expect(STAND_IN_MARKER).toBe("truthboard:stand-in-session-provider");
});

test("issuer and audience match the Convex auth config", async () => {
  const convex = await import("../../../../convex/identity/authProviders");
  expect(STAND_IN_ISSUER).toBe(convex.STAND_IN_ISSUER);
  expect(STAND_IN_APPLICATION_ID).toBe(convex.STAND_IN_APPLICATION_ID);
});
