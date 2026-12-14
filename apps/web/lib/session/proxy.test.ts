import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "../../proxy";

const KEYS = ["NODE_ENV", "TRUTHBOARD_LOCAL_ONLY", "E2E_TEST_MODE", "TRUTHBOARD_DEV_AUTO_SIGNIN", "CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"] as const;
const ON = { NODE_ENV: "development", TRUTHBOARD_LOCAL_ONLY: "1", E2E_TEST_MODE: "1", TRUTHBOARD_DEV_AUTO_SIGNIN: "e2e-candidate" };

function run(env: Record<string, string>, url: string, headers: Record<string, string> = {}) {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete (process.env as Record<string, string | undefined>)[k];
  Object.assign(process.env, env);
  try {
    return proxy(new NextRequest(url, { headers }));
  } finally {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete (process.env as Record<string, string | undefined>)[k];
      else (process.env as Record<string, string | undefined>)[k] = saved[k];
    }
  }
}

describe("proxy auto sign-in", () => {
  it("redirects a signed-out candidate page visit to the local quick sign-in", () => {
    const response = run(ON, "http://127.0.0.1:3000/candidate/profile");
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") as string);
    expect(location.pathname).toBe("/api/test-session");
    expect(location.searchParams.get("as")).toBe("e2e-candidate");
    expect(location.searchParams.get("to")).toBe("/candidate/profile");
  });

  it("never redirects in production", () => {
    const response = run({ ...ON, NODE_ENV: "production" }, "http://127.0.0.1:3000/candidate");
    expect(response.headers.get("location")).toBeNull();
  });

  it("never redirects off a loopback host", () => {
    const response = run(ON, "http://example.com:3000/candidate");
    expect(response.headers.get("location")).toBeNull();
  });

  it("never redirects without test mode, or beside a live Clerk key", () => {
    expect(run({ ...ON, E2E_TEST_MODE: "0" }, "http://127.0.0.1:3000/candidate").headers.get("location")).toBeNull();
    expect(run({ ...ON, CLERK_SECRET_KEY: "sk_live_x" }, "http://127.0.0.1:3000/candidate").headers.get("location")).toBeNull();
  });

  it("does not turn an unsafe request path into a redirect target", () => {
    for (const path of ["/candidate/%2e%2e/admin", "/candidate//evil.example", "/other"]) {
      const response = run(ON, `http://127.0.0.1:3000${path}`);
      const location = response.headers.get("location");
      expect(location === null || ["localhost", "127.0.0.1"].includes(new URL(location).hostname), `${path} -> ${location}`).toBe(true);
      if (location) expect(new URL(location).searchParams.get("to")).toMatch(/^\/[A-Za-z0-9_\/-]*$/);
    }
  });

  it("leaves non-document requests alone", () => {
    const response = run(ON, "http://127.0.0.1:3000/candidate", { "sec-fetch-dest": "script" });
    expect(response.headers.get("location")).toBeNull();
  });
});
