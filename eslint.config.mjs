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
    files: ["packages/egress/src/egress.ts", "packages/egress/test/egress.test.ts"],
    rules: { "boundary/no-direct-egress": ["error", "sdk-only"] },
  },
];
