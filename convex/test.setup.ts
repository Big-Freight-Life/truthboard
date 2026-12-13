/// <reference types="vite/client" />
// Test-only: lists the backend modules for convex-test. The extra dot in the name keeps Convex from deploying it.
export const modules = import.meta.glob(["./**/*.{ts,js}", "!./**/*.test.ts", "!./**/*.test-helper.ts", "!./**/*.d.ts", "!./test.setup.ts"]);
