import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convexFiles } from '../import-boundary.mjs';
import { findProviderReferences } from '../identity-boundary.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('nothing in convex/ outside convex/identity imports or names the identity provider', async () => {
  const files = await convexFiles(path.join(repo, 'convex'));
  const sources = await Promise.all(files.map(async (file) => ({ file: path.relative(repo, file), text: await readFile(file, 'utf8') })));
  assert.ok(sources.some((s) => s.file.startsWith('convex/authz/')), 'scan must reach convex/authz');
  assert.ok(sources.some((s) => s.file.startsWith('convex/identity/')), 'scan must reach convex/identity');
  assert.deepEqual(findProviderReferences(sources), []);
});

test('an import of a provider package from authz or a domain folder is rejected, however it is written', () => {
  for (const text of [
    'import { verifyToken } from "@clerk/backend";',
    'import type { User } from "@clerk/backend";',
    'export * from "@clerk/nextjs/server";',
    'const c = await import("@clerk/backend");',
    'const c = require("@clerk/backend");',
    'import { Webhook } from "svix";',
  ]) {
    for (const file of ['convex/authz/index.ts', 'convex/candidate/x.ts', 'convex/jobs/x.ts', 'convex/http.ts']) {
      assert.ok(findProviderReferences([{ file, text }]).length >= 1, `${file}: ${text}`);
    }
  }
});

test('naming the provider at all in authz or a domain folder is rejected, comments and strings included', () => {
  for (const text of ['const provider = "clerk";', '// read the Clerk org claim', 'if (identity.issuer.includes("CLERK")) {}', 'type ClerkClaims = {}']) {
    for (const file of ['convex/authz/index.ts', 'convex/candidate/x.ts', 'convex/authz/x.test.ts']) {
      assert.ok(findProviderReferences([{ file, text }]).length >= 1, `${file}: ${text}`);
    }
  }
});

test('the identity adapter folder and generated code may name the provider', () => {
  for (const file of ['convex/identity/authProviders.ts', 'convex/identity/clerkAdapter.ts', 'convex/_generated/api.d.ts']) {
    assert.deepEqual(findProviderReferences([{ file, text: 'import { Webhook } from "svix"; const p = "clerk";' }]), [], file);
  }
});

test('a folder whose name only starts like identity is not exempt', () => {
  assert.ok(findProviderReferences([{ file: 'convex/identityx/a.ts', text: 'const p = "clerk";' }]).length >= 1);
  assert.ok(findProviderReferences([{ file: 'convex/identity.ts', text: 'const p = "clerk";' }]).length >= 1);
});
