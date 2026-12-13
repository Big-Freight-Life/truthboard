import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["convex/**/*.test.ts"], server: { deps: { inline: ["convex-test"] } } },
});
