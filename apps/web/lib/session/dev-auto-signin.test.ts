import { describe, expect, it } from "vitest";
import { devAutoSignInRedirect } from "./stand-in-gate";

const ENV = { NODE_ENV: "development", E2E_TEST_MODE: "1", TRUTHBOARD_LOCAL_ONLY: "1", TRUTHBOARD_DEV_AUTO_SIGNIN: "e2e-candidate" };
const ask = (over: Partial<{ env: Record<string, string | undefined>; url: string; cookie: string | null; dest: string | null }> = {}) =>
  devAutoSignInRedirect({
    env: over.env ?? ENV,
    url: over.url ?? "http://127.0.0.1:3617/candidate",
    cookie: over.cookie === undefined ? null : over.cookie,
    fetchDest: over.dest === undefined ? "document" : over.dest,
  });

describe("dev auto sign-in", () => {
  it("sends a signed-out candidate page visit through the local quick sign-in, back to the same page", () => {
    expect(ask()).toBe("/api/test-session?as=e2e-candidate&to=%2Fcandidate");
    expect(ask({ url: "http://localhost:3617/candidate/evidence" })).toBe("/api/test-session?as=e2e-candidate&to=%2Fcandidate%2Fevidence");
  });
  it("does nothing unless the variable is set (off by default)", () => {
    expect(ask({ env: { ...ENV, TRUTHBOARD_DEV_AUTO_SIGNIN: undefined } })).toBeNull();
    expect(ask({ env: { ...ENV, TRUTHBOARD_DEV_AUTO_SIGNIN: "" } })).toBeNull();
  });
  it("does nothing in production, without test mode, without local-only, or off loopback", () => {
    expect(ask({ env: { ...ENV, NODE_ENV: "production" } })).toBeNull();
    expect(ask({ env: { ...ENV, NODE_ENV: "test" } })).toBeNull();
    expect(ask({ env: { ...ENV, E2E_TEST_MODE: undefined } })).toBeNull();
    expect(ask({ env: { ...ENV, TRUTHBOARD_LOCAL_ONLY: undefined } })).toBeNull();
    expect(ask({ url: "http://example.com/candidate" })).toBeNull();
    expect(ask({ url: "http://192.168.1.5:3617/candidate" })).toBeNull();
  });
  it("does nothing beside a live Clerk key", () => {
    expect(ask({ env: { ...ENV, CLERK_SECRET_KEY: "sk_live_x" } })).toBeNull();
  });
  it("does nothing when already signed in", () => {
    expect(ask({ cookie: "a=b; tb_stand_in=abc.def.ghi" })).toBeNull();
  });
  it("only acts on candidate page navigations, never on the marketing site, APIs or assets", () => {
    expect(ask({ url: "http://127.0.0.1:3617/" })).toBeNull();
    expect(ask({ url: "http://127.0.0.1:3617/api/test-session" })).toBeNull();
    expect(ask({ url: "http://127.0.0.1:3617/candidates" })).toBeNull();
    expect(ask({ url: "http://127.0.0.1:3617/candidate", dest: "script" })).toBeNull();
    expect(ask({ url: "http://127.0.0.1:3617/candidate", dest: "image" })).toBeNull();
  });
  it("treats a missing fetch destination (old clients, curl) as a page visit", () => {
    expect(ask({ dest: null })).toBe("/api/test-session?as=e2e-candidate&to=%2Fcandidate");
  });
  it("refuses a malformed subject rather than building a URL from it", () => {
    expect(ask({ env: { ...ENV, TRUTHBOARD_DEV_AUTO_SIGNIN: "Bad Subject&x=1" } })).toBeNull();
    expect(ask({ env: { ...ENV, TRUTHBOARD_DEV_AUTO_SIGNIN: "../x" } })).toBeNull();
  });
  it("drops query strings so the destination stays a plain local path", () => {
    expect(ask({ url: "http://127.0.0.1:3617/candidate?next=//evil.com" })).toBe("/api/test-session?as=e2e-candidate&to=%2Fcandidate");
  });
});
