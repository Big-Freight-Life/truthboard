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

  test("is refused for any live-looking Clerk key, however it is spelled", () => {
    for (const value of [" sk_live_x", "sk_live_x\n", "SK_LIVE_X", "rk_live_x", "pk_LIVE_x", "xx_live", "live_key"]) {
      expect(isStandInEnabled({ NODE_ENV: "test", E2E_TEST_MODE: "1", CLERK_SECRET_KEY: value })).toBe(false);
      expect(isStandInEnabled({ NODE_ENV: "test", E2E_TEST_MODE: "1", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: value })).toBe(false);
    }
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
    expect(Object.keys(claims).sort()).toEqual(["aud", "exp", "iat", "iss", "sat", "sid", "sub"]);
    expect(claims.exp - claims.iat).toBeLessThanOrEqual(3600);
    // (AC1) A new sign-in session each time: an id the session ledger accepts, started now.
    expect(claims.sid).toMatch(/^sess_[A-Za-z0-9_-]{16}$/);
    expect(claims.sat).toBe(claims.iat);
    const again = decode(cookieToken(await handleStandIn(post({ subject: "candidate-1" }), ENABLED)).split(".")[1]);
    expect(again.sid).not.toBe(claims.sid);
    const ok = verify("sha256", Buffer.from(`${header}.${payload}`), { key: createPublicKey({ key: publicJwk, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
    expect(ok).toBe(true);
  });

  test("never puts a role or session type in the token, whatever the request says", async () => {
    const response = await handleStandIn(post({ subject: "x1", role: "operator", sessionType: "operator-web", isAdmin: true }), ENABLED);
    const claims = decode(cookieToken(response).split(".")[1]);
    expect(JSON.stringify(claims)).not.toMatch(/operator|role|admin|sessionType/i);
  });

  test("(J1) adds a verified work email when one is asked for, and refuses a malformed one", async () => {
    const claims = decode(cookieToken(await handleStandIn(post({ subject: "recruiter-1", email: "Sam@Northwind.Example" }), ENABLED)).split(".")[1]);
    expect(claims).toMatchObject({ sub: "recruiter-1", email: "sam@northwind.example", email_verified: true });
    expect(Object.keys(claims).sort()).toEqual(["aud", "email", "email_verified", "exp", "iat", "iss", "sat", "sid", "sub"]);
    for (const email of ["", "sam", "sam@", "@x.example", "a b@x.example", "<b>@x.example", 5, `${"a".repeat(250)}@x.example`]) {
      expect((await handleStandIn(post({ subject: "recruiter-1", email }), ENABLED)).status, String(email)).toBe(400);
    }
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

describe("handleStandIn quick sign-in (GET ?as=)", () => {
  const LOCAL = { ...ENABLED, TRUTHBOARD_LOCAL_ONLY: "1" } as const;
  // Browsers send Sec-Fetch-Site; "none" is a typed URL or bookmark. Tests that need it absent build the request themselves.
  const quick = (query: string, extra: Record<string, string> = {}, host = "127.0.0.1:3617") =>
    new Request(`http://${host}/api/test-session?${query}`, { method: "GET", headers: { "sec-fetch-site": "none", ...extra } });

  test("signs in as the subject and redirects to the page, with the same cookie a POST sets", async () => {
    const response = await handleStandIn(quick("as=candidate-1&to=/candidate"), LOCAL);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/candidate");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Strict/);
    const [, payload] = cookieToken(response).split(".");
    expect(decode(payload)).toMatchObject({ sub: "candidate-1", iss: STAND_IN_ISSUER, aud: STAND_IN_APPLICATION_ID });
    expect(Object.keys(decode(payload)).sort()).toEqual(["aud", "exp", "iat", "iss", "sat", "sid", "sub"]);
  });

  test("(J1) can sign in with a verified work email", async () => {
    const response = await handleStandIn(quick("as=recruiter-1&to=/recruiter/company&email=sam%40northwind.example"), LOCAL);
    expect(response.status).toBe(303);
    expect(decode(cookieToken(response).split(".")[1])).toMatchObject({ sub: "recruiter-1", email: "sam@northwind.example", email_verified: true });
    expect((await handleStandIn(quick("as=recruiter-1&email=not-an-email"), LOCAL)).status).toBe(400);
  });

  test("defaults to /candidate", async () => {
    expect((await handleStandIn(quick("as=candidate-1"), LOCAL)).headers.get("location")).toBe("/candidate");
  });

  test("only ever redirects to a path on this site", async () => {
    for (const to of ["//evil.example", "https://evil.example/x", "/\\evil.example", "candidate", "/a?b=c", "/a b", "javascript:alert(1)", "/%2e%2e/x"]) {
      const response = await handleStandIn(quick(`as=candidate-1&to=${encodeURIComponent(to)}`), LOCAL);
      expect(response.status, to).toBe(400);
      expect(response.headers.get("set-cookie"), to).toBeNull();
    }
  });

  test("refuses a bad subject and signs nobody in", async () => {
    for (const as of ["", "Bad Subject", "../x", "A".repeat(65)]) {
      const response = await handleStandIn(quick(`as=${encodeURIComponent(as)}`), LOCAL);
      expect(response.status, as).toBe(400);
      expect(response.headers.get("set-cookie"), as).toBeNull();
    }
  });

  test("refuses a cross-site navigation (login CSRF) but accepts a typed URL and same-origin", async () => {
    expect((await handleStandIn(quick("as=candidate-1", { "sec-fetch-site": "cross-site" }), LOCAL)).status).toBe(403);
    expect((await handleStandIn(quick("as=candidate-1", { "sec-fetch-site": "same-site" }), LOCAL)).status).toBe(403);
    // A top-level navigation from another site gets a confirm page, never a cookie.
    for (const site of ["cross-site", "same-site"]) {
      const page = await handleStandIn(quick("as=candidate-1&to=/candidate", { "sec-fetch-site": site, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }), LOCAL);
      expect(page.status).toBe(200);
      expect(page.headers.get("set-cookie")).toBeNull();
      const html = await page.text();
      expect(html).toContain("Continue as candidate-1");
      expect(html).toContain('href="/api/test-session?as=candidate-1&amp;to=%2Fcandidate"'.replace("&amp;", "&"));
      expect(html).not.toContain("<script");
    }
    // A cross-site request that isn't a top-level page load (image, fetch, iframe) is still refused.
    expect((await handleStandIn(quick("as=candidate-1", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" }), LOCAL)).status).toBe(403);
    expect((await handleStandIn(quick("as=candidate-1", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" }), LOCAL)).status).toBe(403);
    // Invalid input is refused before any page is shown.
    expect((await handleStandIn(quick("as=Bad%20Subject", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }), LOCAL)).status).toBe(400);
    expect((await handleStandIn(quick("as=candidate-1", { "sec-fetch-site": "none" }), LOCAL)).status).toBe(303);
    expect((await handleStandIn(quick("as=candidate-1", { "sec-fetch-site": "same-origin" }), LOCAL)).status).toBe(303);
  });

  test("requires fetch metadata: a GET without Sec-Fetch-Site (a script, curl or a stripping proxy) signs nobody in", async () => {
    for (const host of ["127.0.0.1:3617", "localhost:3617", "[::1]:3617"]) {
      const response = await handleStandIn(new Request(`http://${host}/api/test-session?as=candidate-1&to=/candidate`, { method: "GET" }), LOCAL);
      expect(response.status, host).toBe(403);
      expect(await response.json(), host).toEqual({ error: "fetch_metadata_required" });
      expect(response.headers.get("set-cookie"), host).toBeNull();
    }
    // An empty or unknown value is not a same-origin or typed navigation either.
    for (const site of ["", "same-origin, none", "SAME-ORIGIN"]) {
      const response = await handleStandIn(quick("as=candidate-1", { "sec-fetch-site": site }), LOCAL);
      expect(response.status, JSON.stringify(site)).toBe(403);
      expect(response.headers.get("set-cookie"), JSON.stringify(site)).toBeNull();
    }
  });

  test("exists only locally: needs the local-only flag and a loopback host, and the stand-in itself must be enabled", async () => {
    expect((await handleStandIn(quick("as=candidate-1"), ENABLED)).status).toBe(404);
    expect((await handleStandIn(quick("as=candidate-1", {}, "example.com"), LOCAL)).status).toBe(404);
    expect((await handleStandIn(quick("as=candidate-1", {}, "192.168.1.5:3617"), LOCAL)).status).toBe(404);
    for (const host of ["localhost:3617", "127.0.0.1:3617", "[::1]:3617"]) expect((await handleStandIn(quick("as=candidate-1", {}, host), LOCAL)).status, host).toBe(303);
    expect((await handleStandIn(quick("as=candidate-1"), { ...LOCAL, E2E_TEST_MODE: "0" })).status).toBe(404);
    expect((await handleStandIn(quick("as=candidate-1"), { ...LOCAL, NODE_ENV: "production" })).status).toBe(404);
    expect((await handleStandIn(quick("as=candidate-1"), { ...LOCAL, CLERK_SECRET_KEY: "sk_live_x" })).status).toBe(404);
  });

  test("fails closed when the key is missing", async () => {
    expect((await handleStandIn(quick("as=candidate-1"), { ...LOCAL, TRUTHBOARD_STAND_IN_PRIVATE_JWK: undefined })).status).toBe(500);
  });

  test("a plain GET without ?as= still just reports the cookie", async () => {
    const response = await handleStandIn(new Request("http://127.0.0.1/api/test-session", { headers: { cookie: "tb_stand_in=abc" } }), LOCAL);
    expect(await response.json()).toEqual({ token: "abc" });
  });
});
