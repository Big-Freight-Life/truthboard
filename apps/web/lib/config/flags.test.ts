import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { socialProviders } from "./flags";

describe("socialProviders", () => {
  test("is empty unless TRUTHBOARD_OAUTH_ENABLED is exactly 1", () => {
    for (const value of [undefined, "", "0", "true", "yes", " 1"]) {
      expect(socialProviders({ TRUTHBOARD_OAUTH_ENABLED: value }), String(value)).toEqual([]);
    }
  });

  test("is off in production even if the flag is set, until Ray approves enabling it", () => {
    expect(socialProviders({ NODE_ENV: "production", TRUTHBOARD_OAUTH_ENABLED: "1" })).toEqual([]);
  });

  test("lists the approved providers only when explicitly enabled outside production", () => {
    expect(socialProviders({ NODE_ENV: "development", TRUTHBOARD_OAUTH_ENABLED: "1" })).toEqual(["oauth_linkedin_oidc", "oauth_google"]);
  });
});

test("no source file outside the flag module names an OAuth strategy", () => {
  const root = path.resolve(__dirname, "../..");
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (["node_modules", ".next", ".next-leak-check", "test-results", "playwright-report"].includes(name)) continue;
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx|mjs)$/.test(name) && !/flags(\.test)?\.ts$/.test(name) && /oauth_[a-z]/.test(readFileSync(full, "utf8"))) offenders.push(full);
    }
  };
  walk(root);
  expect(offenders).toEqual([]);
});
