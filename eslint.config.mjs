import tseslint from "typescript-eslint";
import noDirectEgress from "./scripts/eslint-rules/no-direct-egress.mjs";

export default [
  {
    ignores: [
      "node_modules/**", "**/.next/**", "**/coverage/**", "**/test-results/**", "**/playwright-report/**",
      "convex/_generated/**",
    ],
  },
  {
    files: ["**/*.{js,mjs,cjs,ts,tsx,mts,cts}"],
    languageOptions: { parser: tseslint.parser, parserOptions: { sourceType: "module" } },
    plugins: { boundary: { rules: { "no-direct-egress": noDirectEgress } } },
    rules: { "boundary/no-direct-egress": "error" },
  },
  {
    // Local-only test tooling that shells out to the Convex CLI; neither file is part of any build.
    files: ["apps/web/e2e/support/candidate.ts", "scripts/e2e-prepare.mjs"],
    rules: { "boundary/no-direct-egress": ["error", "sdk-only"] },
  },
  {
    // The browser's file upload to the app's own Convex storage endpoint; the file itself restricts the target (see its tests).
    files: ["apps/web/lib/candidate/upload-transport.ts"],
    rules: { "boundary/no-direct-egress": ["error", "sdk-only"] },
  },
  {
    files: ["packages/egress/src/egress.ts", "packages/egress/test/egress.test.ts"],
    rules: { "boundary/no-direct-egress": ["error", "sdk-only"] },
  },
];
