import { describe, expect, test } from "vitest";
import { chooseSessionKind } from "./choose";

describe("chooseSessionKind", () => {
  test("uses Clerk in production regardless of E2E_TEST_MODE", () => {
    expect(chooseSessionKind({ NODE_ENV: "production", E2E_TEST_MODE: "1", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x" })).toBe("clerk");
  });
  test("uses the stand-in only when it is enabled", () => {
    expect(chooseSessionKind({ NODE_ENV: "development", E2E_TEST_MODE: "1" })).toBe("stand-in");
    expect(chooseSessionKind({ NODE_ENV: "development", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_test_x" })).toBe("clerk");
  });
  test("is none when nothing is configured", () => {
    expect(chooseSessionKind({ NODE_ENV: "development" })).toBe("none");
  });
  test("a live Clerk key disables the stand-in even in E2E_TEST_MODE", () => {
    expect(chooseSessionKind({ NODE_ENV: "development", E2E_TEST_MODE: "1", NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk_live_x" })).toBe("clerk");
  });
});
