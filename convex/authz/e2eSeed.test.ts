import { afterEach, describe, expect, it, vi } from "vitest";
import { isLoopbackUrl } from "./e2eSeed";

describe("e2e seed guard", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("treats only loopback deployment URLs as local", () => {
    expect(isLoopbackUrl("http://127.0.0.1:3210")).toBe(true);
    expect(isLoopbackUrl("http://localhost:3210")).toBe(true);
    for (const bad of [undefined, "", "garbage", "https://happy-animal-123.convex.cloud", "http://127.0.0.1.evil.example"]) {
      expect(isLoopbackUrl(bad), String(bad)).toBe(false);
    }
  });
});
