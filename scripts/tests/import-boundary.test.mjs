import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convexFiles, findBadModuleNames, findUnboundedReads, findUnindexedQueries, findViolations, findSimulatedJudgeUse, listFullReads, MAX_TAKE, OPERATOR_PAYLOAD_NAMES, REV9_OPERATOR_OPS, SIMULATED_JUDGE_NAMES, Z2_TABLES } from '../import-boundary.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('the current backend code respects the protected-table boundary', async () => {
  const files = await convexFiles(path.join(repo, 'convex'));
  const sources = await Promise.all(files.map(async (file) => ({ file: path.relative(repo, file), text: await readFile(file, 'utf8') })));
  assert.ok(sources.length > 3, 'scan must actually find backend files');
  assert.deepEqual(findViolations(sources), []);
});

test('reading a protected table outside convex/authz is rejected', () => {
  const bad = [{ file: 'convex/jobs/list.ts', text: 'export const f = query(async (ctx) => ctx.db.query("memberships").collect());' }];
  assert.ok(findViolations(bad).length >= 1);
});

test('direct id reads and writes outside authz and identity are rejected', () => {
  for (const call of ['ctx.db.get(id)', 'ctx.db.patch(id, {})', 'ctx.db.replace(id, {})', 'ctx.db.delete(id)']) {
    assert.ok(findViolations([{ file: 'convex/feature/x.ts', text: call }]).length >= 1, call);
  }
});

test('log tables are touched only by authz/logs.ts, and logs.ts never updates or deletes', () => {
  assert.ok(findViolations([{ file: 'convex/authz/data.ts', text: 'ctx.db.query("auditLog")' }]).length >= 1);
  assert.ok(findViolations([{ file: 'convex/authz/logs.ts', text: 'await ctx.db.patch(row._id, {})' }]).length >= 1);
  assert.equal(findViolations([{ file: 'convex/authz/logs.ts', text: 'await ctx.db.insert("auditLog", {})' }]).length, 0);
});

test('tests, generated code and the schema are exempt', () => {
  for (const file of ['convex/x/a.test.ts', 'convex/_generated/api.d.ts', 'convex/schema.ts', 'convex/test.setup.ts']) {
    assert.deepEqual(findViolations([{ file, text: 'ctx.db.query("memberships"); ctx.db.get(id)' }]), [], file);
  }
});

test('aliasing or destructuring the database handle outside authz is rejected', () => {
  for (const text of [
    'const d = ctx.db; d.query("memberships")',
    'const { db } = ctx; db.query(tableName)',
    'const read = ctx.db.query.bind(ctx.db)',
    'ctx.db.normalizeId(name)',
    'ctx.db.query(`${prefix}ships`)',
    'const t = "mem" + "berships"; ctx.db.query(t)',
  ]) {
    assert.equal(findViolations([{ file: 'convex/feature/x.ts', text }]).length >= 1, true, text);
  }
});

test('a direct literal read or insert of a non-protected table stays allowed outside authz', () => {
  for (const text of ['ctx.db.query("users").collect()', 'ctx.db.insert("users", { role: "candidate" })', 'await ctx.db.query(`users`).first()']) {
    assert.deepEqual(findViolations([{ file: 'convex/feature/x.ts', text }]), [], text);
  }
});

test('v.id validators naming protected tables stay allowed outside authz', () => {
  assert.deepEqual(findViolations([{ file: 'convex/feature/x.ts', text: 'const args = { jobId: v.id("jobs"), company: v.id("companies") };' }]), []);
});

test('concatenated, asserted, parenthesized or conditional table expressions are rejected', () => {
  for (const text of [
    'ctx.db.query("candidate" + "Settings")',
    'ctx.db.query("users" as any)',
    'ctx.db.query(<any>"users")',
    'ctx.db.query(("users"))',
    'ctx.db.query(flag ? "users" : "blocks")',
    'ctx.db.query(String("users"))',
    'ctx["db"].query("users")',
  ]) {
    assert.ok(findViolations([{ file: 'convex/feature/x.ts', text }]).length >= 1, text);
  }
});

test('a test file that imports a Convex function builder under any alias is not exempt', () => {
  const aliased = 'import { query as q } from "../_generated/server";\nexport const leak = q({ handler: (ctx) => ctx.db.query("memberships").collect() });';
  assert.ok(findViolations([{ file: 'convex/feature/sneaky.test.ts', text: aliased }]).length >= 1);
  const viaConvexServer = 'import { internalMutation as m } from "convex/server";\nexport const x = m({});\nctx.db.get(id);';
  assert.ok(findViolations([{ file: 'convex/feature/sneaky.test-helper.ts', text: viaConvexServer }]).length >= 1);
});

test('a genuine test file that uses no builders stays exempt', () => {
  const text = 'import { convexTest } from "convex-test";\nawait t.run((ctx) => ctx.db.query("memberships").collect());';
  assert.deepEqual(findViolations([{ file: 'convex/feature/real.test.ts', text }]), []);
});

test('a file named *.test.ts that defines Convex functions is not exempt', () => {
  const sneaky = 'export const leak = query({ handler: (ctx) => ctx.db.query("memberships").collect() });';
  assert.equal(findViolations([{ file: 'convex/feature/sneaky.test.ts', text: sneaky }]).length >= 1, true);
  assert.equal(findViolations([{ file: 'convex/feature/sneaky.test-helper.ts', text: sneaky }]).length >= 1, true);
});

test('a test file that reaches the Convex server module in any runtime form is not exempt', () => {
  const body = 'ctx.db.query("memberships");';
  const forms = {
    namespace: 'import * as server from "../_generated/server";\nexport const q = server.query({});\n',
    reexport: 'export { query as q } from "../_generated/server";\n',
    reexportAll: 'export * from "convex/server";\n',
    dynamic: 'const server = await import("../_generated/server");\n',
    require: 'const server = require("../_generated/server");\n',
    sameDirectory: 'import { mutation } from "./_generated/server";\n',
    deepRelative: 'import { action } from "../../convex/_generated/server";\n',
    sideEffect: 'import "../_generated/server";\n',
  };
  for (const [name, head] of Object.entries(forms)) {
    assert.ok(findViolations([{ file: 'convex/feature/sneaky.test.ts', text: head + body }]).length >= 1, name);
  }
});

test('a purely type-only import of the server module does not remove the test exemption', () => {
  for (const head of [
    'import type { MutationCtx } from "../_generated/server";\n',
    'import { type MutationCtx, type QueryCtx } from "../_generated/server";\n',
  ]) {
    assert.deepEqual(findViolations([{ file: 'convex/feature/real.test.ts', text: head + 'ctx.db.query("memberships");' }]), [], head);
  }
});

// Candidate domain: convex/candidate may touch only its own tables, and every public function must authorize.
const guarded = 'export const approve = mutation({ args: {}, handler: async (ctx) => { const { candidateId } = await requireCandidate(ctx); return ctx.db.query("receipts").collect(); } });';

test('the candidate domain may read and write its own tables and users', () => {
  for (const text of [guarded, guarded.replace('"receipts"', '"sources"'), guarded.replace('"receipts"', '"excerpts"'), guarded.replace('"receipts"', '"users"')]) {
    assert.deepEqual(findViolations([{ file: 'convex/candidate/receipts.ts', text }]), [], text);
  }
});

test('the candidate domain may not name protected or other-domain tables', () => {
  for (const table of ['memberships', 'companies', 'revealGrants', 'auditLog', 'candidateSettings', 'jobs']) {
    assert.ok(findViolations([{ file: 'convex/candidate/receipts.ts', text: guarded.replace('"receipts"', `"${table}"`) }]).length >= 1, table);
  }
});

test('the candidate domain may use v.id only for its own tables and users', () => {
  const withId = (table) => `const args = { id: v.id("${table}") };`;
  for (const table of ['receipts', 'sources', 'excerpts', 'users']) assert.deepEqual(findViolations([{ file: 'convex/candidate/x.ts', text: withId(table) }]), [], table);
  for (const table of ['companies', 'jobs', 'memberships', 'revealGrants']) assert.ok(findViolations([{ file: 'convex/candidate/x.ts', text: withId(table) }]).length >= 1, table);
});

test('candidate-owned tables are off limits outside convex/candidate and convex/authz', () => {
  for (const file of ['convex/jobs/list.ts', 'convex/recruiter/read.ts', 'convex/operator/x.ts']) {
    for (const table of ['receipts', 'sources', 'excerpts']) {
      assert.ok(findViolations([{ file, text: `ctx.db.query("${table}").collect()` }]).length >= 1, `${file} ${table}`);
    }
  }
  assert.deepEqual(findViolations([{ file: 'convex/authz/data.ts', text: 'ctx.db.query("receipts").collect()' }]), []);
  assert.deepEqual(findViolations([{ file: 'convex/feature/x.ts', text: 'const args = { id: v.id("receipts") };' }]), []);
});

test('every public function in the candidate domain must call requireCandidate', () => {
  const unguarded = 'export const leak = query({ args: {}, handler: async (ctx) => ctx.db.query("receipts").collect() });';
  assert.ok(findViolations([{ file: 'convex/candidate/receipts.ts', text: unguarded }]).length >= 1);
  for (const builder of ['query', 'mutation', 'action']) {
    assert.ok(findViolations([{ file: 'convex/candidate/a.ts', text: unguarded.replace('query(', `${builder}(`) }]).length >= 1, builder);
  }
  // a guard that only appears in a comment or a string does not count
  assert.ok(findViolations([{ file: 'convex/candidate/a.ts', text: 'export const x = query({ handler: async (ctx) => { /* requireCandidate(ctx) */ const s = "requireCandidate(ctx)"; return 1; } });' }]).length >= 1);
  // internal functions are server-only and exempt
  assert.deepEqual(findViolations([{ file: 'convex/candidate/a.ts', text: 'export const sweep = internalMutation({ handler: async (ctx) => ctx.db.query("receipts").collect() });' }]), []);
});

test('an unguarded public builder is rejected however it is exported, aliased or declared', () => {
  const body = '({ args: {}, handler: async (ctx) => ctx.db.query("receipts").collect() })';
  const forms = {
    exportAlias: `import { query } from "../_generated/server";\nconst unguarded = query${body};\nexport { unguarded as leak };`,
    exportDefault: `import { mutation } from "../_generated/server";\nexport default mutation${body};`,
    aliasedImport: `import { query as q } from "../_generated/server";\nexport const leak = q${body};`,
    aliasedMutation: `import { mutation as m } from "convex/server";\nconst leak = m${body};\nexport { leak };`,
    namespace: `import * as server from "../_generated/server";\nexport const leak = server.query${body};`,
    notExported: `import { action } from "../_generated/server";\nconst hidden = action${body};\nexport const other = hidden;`,
    reassigned: `import { query } from "../_generated/server";\nlet leak;\nleak = query${body};\nexport { leak };`,
  };
  for (const [name, text] of Object.entries(forms)) {
    assert.ok(findViolations([{ file: 'convex/candidate/a.ts', text }]).some((v) => v.rule.includes('requireCandidate')), name);
  }
});

test('the same forms pass when the builder really calls requireCandidate', () => {
  const guardedBody = '({ args: {}, handler: async (ctx) => { await requireCandidate(ctx); return 1; } })';
  for (const text of [
    `import { query as q } from "../_generated/server";\nexport const ok = q${guardedBody};`,
    `import { mutation } from "../_generated/server";\nconst fn = mutation${guardedBody};\nexport { fn as ok };`,
    `import * as server from "../_generated/server";\nexport const ok = server.query${guardedBody};`,
    `import { mutation } from "../_generated/server";\nexport default mutation${guardedBody};`,
  ]) assert.deepEqual(findViolations([{ file: 'convex/candidate/a.ts', text }]), [], text);
});

test('only convex/candidate/validation.ts may write a non-null receipt validation record', () => {
  const forge = 'await ctx.db.patch(id, { validation: { receiptId: "x", receiptVersion: 1, claimHash: "h", inputsHash: "i" } });';
  const insert = 'await ctx.db.insert("receipts", { claim: "c", validation: recordFromElsewhere });';
  const shorthand = 'const validation = makeIt(); await ctx.db.patch(id, { validation });';
  for (const text of [forge, insert, shorthand]) {
    assert.ok(findViolations([{ file: 'convex/candidate/receipts.ts', text }]).some((v) => v.rule.includes('validation')), text);
    assert.deepEqual(findViolations([{ file: 'convex/candidate/validation.ts', text }]).filter((v) => v.rule.includes('validation')), [], text);
  }
  // clearing it is always fine, and type annotations that merely mention the field are not writes
  assert.deepEqual(findViolations([{ file: 'convex/candidate/receipts.ts', text: 'await ctx.db.patch(id, { validation: null });' }]), []);
  assert.deepEqual(findViolations([{ file: 'convex/candidate/receipts.ts', text: 'type Row = { validation: string | null }; const v = row.validation;' }]), []);
  // forwarding an existing record read from a row is a copy, not a new record
  assert.deepEqual(findViolations([{ file: 'convex/candidate/receipts.ts', text: 'return { id: row._id, validation: row.validation };' }]), []);
  // but a computed or constructed record is not
  assert.ok(findViolations([{ file: 'convex/candidate/receipts.ts', text: 'return { id: row._id, validation: makeValidation(row) };' }]).length >= 1);

  // the candidate schema may define the column with a validator, but only there and only as a `v.<name>(...)` call
  const column = 'export const t = { receipts: defineTable({ validation: v.union(v.null(), v.object({ receiptId: v.string() })) }) };';
  assert.deepEqual(findViolations([{ file: 'convex/candidate/schema.ts', text: column }]), []);
  assert.ok(findViolations([{ file: 'convex/candidate/receipts.ts', text: column }]).some((v) => v.rule.includes('validation')));
  assert.ok(findViolations([{ file: 'convex/candidate/schema.ts', text: 'const r = { validation: makeValidation(row) };' }]).some((v) => v.rule.includes('validation')));
});

test('deployed Convex module paths use only letters, digits and underscores (Convex rejects anything else)', async () => {
  const files = await convexFiles(path.join(repo, 'convex'));
  assert.deepEqual(findBadModuleNames(files.map((file) => path.relative(repo, file))), []);
});

test('the module-name check rejects hyphens and other characters in deployed paths, and ignores test files and generated code', () => {
  for (const bad of ['convex/candidate/ingest-logic.ts', 'convex/candidate/source limits.ts', 'convex/my-domain/a.ts', 'convex/candidate/ingest$.ts']) {
    assert.equal(findBadModuleNames([bad]).length, 1, bad);
  }
  for (const ok of ['convex/candidate/ingestLogic.ts', 'convex/candidate/ingest_logic.ts', 'convex/authz/world.test-helper.ts', 'convex/candidate/ingest.test.ts', 'convex/_generated/api.d.ts', 'convex/auth.config.ts', 'convex/convex.config.ts']) {
    assert.deepEqual(findBadModuleNames([ok]), [], ok);
  }
});

test('the module-name check does not depend on the path prefix and ignores directories outside convex', () => {
  assert.equal(findBadModuleNames(['/Users/someone/my-repo/convex/candidate/ingest-logic.ts']).length, 1);
  assert.equal(findBadModuleNames(['/Users/someone/my-repo/convex/my-domain/a.ts']).length, 1);
  assert.deepEqual(findBadModuleNames(['/Users/some-one/my-repo/convex/candidate/ingestLogic.ts']), []);
  assert.equal(findBadModuleNames(['candidate/ingest-logic.ts']).length, 1);
  assert.deepEqual(findBadModuleNames(['candidate/ingestLogic.ts']), []);
});

test('file storage is reachable only from convex/candidate and convex/authz', () => {
  for (const call of ['ctx.storage.store(blob)', 'ctx.storage.delete(id)', 'ctx.storage.get(id)', 'ctx.storage.generateUploadUrl()', 'const s = ctx.storage; s.delete(id)', 'ctx["storage"].delete(id)']) {
    assert.ok(findViolations([{ file: 'convex/jobs/files.ts', text: call }]).some((v) => v.rule.includes('storage')), call);
  }
  for (const file of ['convex/candidate/uploads.ts', 'convex/authz/data.ts']) {
    assert.deepEqual(findViolations([{ file, text: 'await ctx.storage.store(blob); await ctx.storage.delete(id); await ctx.storage.get(id); await ctx.storage.generateUploadUrl();' }]).filter((v) => v.rule.includes('storage')), [], file);
  }
});

test('no storage url is issued anywhere until the authorized serving path exists', () => {
  for (const file of ['convex/candidate/uploads.ts', 'convex/authz/data.ts', 'convex/jobs/files.ts']) {
    for (const call of ['ctx.storage.getUrl(id)', 'const url = await ctx.storage.getUrl(storageId)', 'const s = ctx.storage; s.getUrl(id)']) {
      assert.ok(findViolations([{ file, text: call }]).some((v) => v.rule.includes('url')), `${file} ${call}`);
    }
  }
});

test('storage rules do not fire on unrelated properties named like storage or in test files', () => {
  assert.deepEqual(findViolations([{ file: 'convex/jobs/x.ts', text: 'const storageLimit = 5; const o = { storageClass: "a" }; ctx.db.query("users")' }]), []);
  assert.deepEqual(findViolations([{ file: 'convex/candidate/uploads.test.ts', text: 't.run((ctx) => ctx.storage.getUrl(id))' }]), []);
});

test('the candidate domain may validate a storage id, and nothing else system-level', () => {
  assert.deepEqual(findViolations([{ file: 'convex/candidate/x.ts', text: 'const a = { id: v.id("_storage") }' }]), []);
  assert.ok(findViolations([{ file: 'convex/candidate/x.ts', text: 'const a = { id: v.id("_scheduled_functions") }' }]).length > 0);
});

test('only the storage metadata read of the system tables is allowed, and only in the candidate domain', () => {
  const ok = 'const m = await ctx.db.system.get("_storage", id)';
  assert.deepEqual(findViolations([{ file: 'convex/candidate/x.ts', text: ok }]), []);
  assert.ok(findViolations([{ file: 'convex/jobs/x.ts', text: ok }]).length > 0);
  for (const bad of ['ctx.db.system.get("_scheduled_functions", id)', 'ctx.db.system.get(table, id)', 'ctx.db.system.query("_storage").collect()', 'const s = ctx.db.system; s.get("_storage", id)']) {
    assert.ok(findViolations([{ file: 'convex/candidate/x.ts', text: bad }]).length > 0, bad);
  }
});

test('identity-owned tables are named only in convex/identity and convex/authz', () => {
  for (const table of ['identities', 'webhookEvents']) {
    for (const file of ['convex/candidate/x.ts', 'convex/jobs/x.ts', 'convex/http.ts']) {
      assert.ok(findViolations([{ file, text: `ctx.db.query("${table}").collect()` }]).length >= 1, `${file} ${table}`);
      assert.ok(findViolations([{ file, text: `ctx.db.insert("${table}", {})` }]).length >= 1, `${file} ${table} insert`);
    }
    for (const file of ['convex/identity/x.ts', 'convex/authz/x.ts']) {
      assert.deepEqual(findViolations([{ file, text: `ctx.db.query("${table}").collect(); ctx.db.insert("${table}", {})` }]), [], `${file} ${table}`);
    }
  }
});

test('the identity folder gets no by-id access and no protected tables', () => {
  for (const text of ['ctx.db.get(id)', 'ctx.db.patch(id, {})', 'ctx.db.delete(id)', 'ctx.db.query("memberships")']) {
    assert.ok(findViolations([{ file: 'convex/identity/x.ts', text }]).length >= 1, text);
  }
});

test('(Z1) the rev 8 employer tables are protected: only convex/authz may read or write them', () => {
  const tables = ['jobAccess', 'shares', 'comments', 'interviewRounds', 'interviewFeedback', 'jobRequests', 'companySettings', 'revealOks', 'inviteLinks', 'inviteTallies', 'reportTimes', 'instanceSettings'];
  for (const table of tables) {
    for (const text of [`ctx.db.query("${table}").collect()`, `ctx.db.insert("${table}", {})`]) {
      for (const file of ['convex/manager/shares.ts', 'convex/candidate/receipts.ts', 'convex/identity/session.ts']) {
        assert.ok(findViolations([{ file, text }]).some((v) => v.rule.includes('protected')), `${file} ${text}`);
      }
      assert.deepEqual(findViolations([{ file: 'convex/authz/x.ts', text }]), [], `authz ${text}`);
    }
  }
});

test('(Z2) the rev 9 tables are protected: only convex/authz may read or write them', () => {
  assert.ok(Z2_TABLES.length >= 38);
  for (const table of [...Z2_TABLES, 'candidateRequests', 'humanRatings', 'notifications', 'policyAcceptances', 'supportTickets', 'writingStyles']) {
    for (const text of [`ctx.db.query("${table}").collect()`, `ctx.db.insert("${table}", {})`]) {
      for (const file of ['convex/notify/bell.ts', 'convex/candidate/receipts.ts', 'convex/identity/session.ts', 'convex/operator/support.ts']) {
        assert.ok(findViolations([{ file, text }]).some((v) => v.rule.includes('protected')), `${file} ${text}`);
      }
      assert.deepEqual(findViolations([{ file: 'convex/authz/x.ts', text }]), [], `authz ${text}`);
    }
  }
});

test('(Z2) a rev 9 operator operation is named only as the op of an operatorRead call', () => {
  const rule = 'rev 9 operator operation named outside operatorRead';
  const has = (file, text) => findViolations([{ file, text }]).some((v) => v.rule === rule);
  assert.equal(REV9_OPERATOR_OPS.length, 7);
  for (const op of REV9_OPERATOR_OPS) {
    for (const file of ['convex/authz/support.ts', 'convex/operator/support.ts']) {
      assert.equal(has(file, `export const x = (ctx) => operatorRead(ctx, { op: "${op}" }, async (c) => null);`), false, `${file} operatorRead ${op}`);
      assert.equal(has(file, `export const x = (ctx) => operatorRead(ctx, { "op": "${op}" }, async (c) => null);`), false, `${file} quoted key ${op}`);
      // Straight to authorize, through a variable, as another argument or another property: refused.
      assert.ok(has(file, `export const x = (ctx) => authorize(ctx, { op: "${op}" });`), `${file} authorize ${op}`);
      assert.ok(has(file, `const op = "${op}"; export const x = (ctx) => operatorRead(ctx, { op }, async () => null);`), `${file} variable ${op}`);
      assert.ok(has(file, `export const x = (ctx) => operatorRead(ctx, { op: "operator.support", next: "${op}" }, async () => null);`), `${file} other property ${op}`);
      assert.ok(has(file, `export const x = (ctx) => operatorRead("${op}", { op: "${op}" }, async () => null);`), `${file} first argument ${op}`);
      assert.ok(has(file, `export const x = (ctx) => other(ctx, { op: "${op}" }, async () => null);`), `${file} other call ${op}`);
    }
    for (const file of ['convex/authz/contract.ts', 'convex/authz/index.ts', 'convex/authz/guards.ts']) {
      assert.equal(has(file, `export const ops = ["${op}"];`), false, `${file} home ${op}`);
    }
  }
});

test('(Z2) the operator payload types and the picker are named only in the contract and the guards', () => {
  const rule = 'operator payload type or picker named outside the contract and the guards';
  const has = (file, text) => findViolations([{ file, text }]).some((v) => v.rule === rule);
  assert.deepEqual([...OPERATOR_PAYLOAD_NAMES], ['OperatorPayload', 'OperatorResult', 'pickOperatorFields']);
  for (const file of ['convex/authz/support.ts', 'convex/authz/index.ts', 'convex/operator/support.ts']) {
    assert.ok(has(file, 'import type { OperatorPayload } from "./contract"; export const f = (row) => row as OperatorPayload<typeof row>;'), `${file} cast`);
    assert.ok(has(file, 'import type { OperatorResult } from "./contract"; export const f = async (): Promise<OperatorResult<{ a: 1 }>> => null;'), `${file} result`);
    assert.ok(has(file, 'import { pickOperatorFields } from "./guards"; export const f = (c, row) => pickOperatorFields(myTables, c, row, ["x"]);'), `${file} picker`);
    assert.ok(has(file, 'import * as contract from "./contract"; export type P = contract.OperatorPayload<{ a: 1 }>;'), `${file} namespace`);
    // String-literal access and string-named import aliases.
    assert.ok(has(file, 'import * as g from "./guards"; export const f = (c, row) => g["pickOperatorFields"](t, c, row, ["x"]);'), `${file} element access`);
    assert.ok(has(file, "import * as g from './guards'; export const f = (c, row) => g[`pickOperatorFields`](t, c, row, ['x']);"), `${file} template access`);
    assert.ok(has(file, 'import type { "OperatorPayload" as P } from "./contract"; export const f = (row) => row as P<typeof row>;'), `${file} string alias`);
    assert.ok(has(file, 'import { "pickOperatorFields" as pick } from "./guards"; export const f = (c, row) => pick(t, c, row, ["x"]);'), `${file} string alias picker`);
    assert.equal(has(file, 'import { operatorFields, operatorRead } from "./guards"; export const f = (ctx) => operatorRead(ctx, { op: "operator.support" }, async (c) => operatorFields(c, row, ["status"]));'), false, `${file} normal reader`);
  }
  for (const file of ['convex/authz/contract.ts', 'convex/authz/guards.ts']) {
    assert.equal(has(file, 'export type OperatorPayload<T> = T; export type OperatorResult<T> = T; export function pickOperatorFields() {}'), false, `${file} home`);
  }
});

test('(JM1) the simulated judge is named only where the evaluation set runs', () => {
  const rule = 'simulated judge named outside the evaluation set (convex/authz/judgment.ts)';
  const has = (file, text) => findViolations([{ file, text }]).some((v) => v.rule === rule);
  assert.deepEqual([...SIMULATED_JUDGE_NAMES], ['simulatedAnswer', 'runEvaluation']);
  for (const file of ['convex/authz/evaluations.ts', 'convex/authz/index.ts', 'convex/judgment/run.ts', 'convex/candidate/x.ts']) {
    assert.ok(has(file, 'import { simulatedAnswer } from "@truthboard/core"; export const f = (q, t, w) => simulatedAnswer(q, t, w);'), `${file} answer`);
    assert.ok(has(file, 'import { runEvaluation } from "@truthboard/core"; export const f = (e, w) => runEvaluation(e, w);'), `${file} run`);
    assert.ok(has(file, 'import * as core from "@truthboard/core"; export const f = (q, t, w) => core.simulatedAnswer(q, t, w);'), `${file} namespace`);
    assert.ok(has(file, 'import * as core from "@truthboard/core"; export const f = (q, t, w) => core["simulatedAnswer"](q, t, w);'), `${file} element access`);
    assert.ok(has(file, 'import { "runEvaluation" as run } from "@truthboard/core"; export const f = (e, w) => run(e, w);'), `${file} string alias`);
    assert.equal(has(file, 'import { checkExample } from "@truthboard/core"; export const f = (e) => checkExample(e);'), false, `${file} other core rule`);
  }
  assert.equal(has('convex/authz/judgment.ts', 'import { runEvaluation, simulatedAnswer } from "@truthboard/core"; export const f = (e, w) => runEvaluation(e, w);'), false, 'home');
  // The module itself, under any name.
  for (const file of ['convex/authz/evaluations.ts', 'convex/judgment/run.ts']) {
    assert.ok(has(file, 'import * as judge from "@truthboard/core/simulated-judge"; export const f = judge;'), `${file} subpath`);
    assert.ok(has(file, 'import * as judge from "../../packages/core/src/simulated-judge"; export const f = judge;'), `${file} relative`);
    assert.ok(has(file, 'export const f = () => import("@truthboard/core/simulated-judge.ts");'), `${file} dynamic`);
  }
  assert.equal(has('convex/authz/judgment.ts', 'import { runEvaluation } from "@truthboard/core/simulated-judge";'), false, 'home subpath');
});

test('(JM1) apps/web and the other packages never reach the simulated judge', async () => {
  const roots = ['apps/web', 'packages'];
  const walk = async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true });
    const nested = await Promise.all(entries.map(async (e) => {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) return ['node_modules', '.next', 'test-results', 'playwright-report'].includes(e.name) ? [] : walk(full);
      return /\.(ts|tsx|js|mjs|cjs)$/.test(e.name) ? [full] : [];
    }));
    return nested.flat();
  };
  const files = (await Promise.all(roots.map((r) => walk(path.join(repo, r))))).flat();
  const sources = await Promise.all(files.map(async (file) => ({ file: path.relative(repo, file), text: await readFile(file, 'utf8') })));
  assert.ok(sources.some((s) => s.file.startsWith('apps/web/')) && sources.some((s) => s.file.startsWith('packages/judgment/')), 'scan must find files');
  assert.ok(sources.some((s) => s.file === 'packages/core/src/simulated-judge.ts'), 'scan must see the module itself');
  assert.deepEqual(findSimulatedJudgeUse(sources), []);
  // The rule itself.
  assert.deepEqual(findSimulatedJudgeUse([
    { file: 'apps/web/lib/x.ts', text: 'import { runEvaluation } from "@truthboard/core/simulated-judge";' },
    { file: 'packages/judgment/x.ts', text: 'import * as j from "@truthboard/core/simulated-judge";' },
    { file: 'apps/web/lib/y.ts', text: 'core.simulatedAnswer(q, t, w)' },
    { file: 'packages/core/test/x.test.ts', text: 'import { runEvaluation } from "../src/simulated-judge";' },
    { file: 'apps/web/lib/z.ts', text: 'import { checkExample } from "@truthboard/core";' },
  ]), ['apps/web/lib/x.ts', 'packages/judgment/x.ts', 'apps/web/lib/y.ts']);
});

test('C4 tables: profiles, consent history and name blocks are protected; upload tickets are candidate-owned (requests and notification choices are Z2 tables)', () => {
  for (const table of ['candidateProfiles', 'consentHistory', 'nameBlocks']) {
    for (const file of ['convex/candidate/x.ts', 'convex/jobs/list.ts']) {
      assert.ok(findViolations([{ file, text: `ctx.db.query("${table}").collect()` }]).length >= 1, `${file} ${table}`);
    }
    assert.deepEqual(findViolations([{ file: 'convex/authz/x.ts', text: `ctx.db.query("${table}").collect()` }]), [], table);
  }
  for (const table of ['uploadTickets']) {
    assert.ok(findViolations([{ file: 'convex/jobs/list.ts', text: `ctx.db.query("${table}").collect()` }]).length >= 1, table);
    assert.deepEqual(findViolations([{ file: 'convex/candidate/x.ts', text: `ctx.db.query("${table}").collect()` }]), [], table);
  }
});

test('(SC1) every database query in convex/ reads through an index', async () => {
  const files = await convexFiles(path.join(repo, 'convex'));
  const sources = await Promise.all(files.map(async (file) => ({ file: path.relative(repo, file), text: await readFile(file, 'utf8') })));
  assert.deepEqual(findUnindexedQueries(sources), []);
});

test('(SC1) the index check refuses a query that does not go straight to withIndex or withSearchIndex', () => {
  const bad = [
    'export const f = query(async (ctx) => ctx.db.query("notes").collect());',
    'export const f = query(async (ctx) => ctx.db.query("notes").take(2));',
    'export const f = query(async (ctx) => ctx.db.query("notes").filter((q) => q.eq(q.field("a"), 1)).withIndex("by_a"));',
    'export const f = query(async (ctx) => ctx.db.query("notes").order("desc").first());',
    'export const f = query(async (ctx) => { const q = ctx.db.query("notes"); return q.withIndex("by_a").collect(); });',
    'export const f = query(async ({ db }) => db.query("notes").collect());',
    'export const f = query(async (ctx) => ctx["db"].query("notes").collect());',
    'export const f = query(async (ctx) => ctx.db["query"]("notes").collect());',
    'export const f = query(async (ctx) => ctx.db.query("notes").withIndex);',
  ];
  for (const text of bad) assert.equal(findUnindexedQueries([{ file: 'convex/notes/list.ts', text }]).length, 1, text);
  // a test file that reaches a server module may define functions, so it is checked too (the read in t.run counts as well)
  const test = 'import { query } from "./_generated/server"; export const f = query(async (ctx) => ctx.db.query("notes").collect()); const rows = await t.run((ctx) => ctx.db.query("notes").collect());';
  assert.equal(findUnindexedQueries([{ file: 'convex/notes/list.test.ts', text: test }]).length, 2);
  // a test file that never reaches a server module is test-only data setup and is not checked
  assert.deepEqual(findUnindexedQueries([{ file: 'convex/notes/list.test.ts', text: 'const rows = await t.run((ctx) => ctx.db.query("notes").collect());' }]), []);
  assert.deepEqual(findUnindexedQueries([{ file: 'convex/notes/list.ts', text: 'const n = ctx.db.query("notes").collect();\nconst m = ctx.db.query("notes").collect();' }]),
    [{ file: 'convex/notes/list.ts', line: 1 }, { file: 'convex/notes/list.ts', line: 2 }]);
});

test('(SC1) the index check accepts withIndex and withSearchIndex, with or without a range', () => {
  const good = [
    'export const f = query(async (ctx) => ctx.db.query("notes").withIndex("by_a", (q) => q.eq("a", 1)).collect());',
    'export const f = query(async (ctx) => ctx.db.query("notes").withIndex("by_seq").order("desc").first());',
    'export const f = query(async (ctx) => ctx.db.query("notes").withSearchIndex("search_body", (q) => q.search("body", "x")).take(5));',
    'export const f = query(async ({ db }) => db.query("notes").withIndex("by_creation_time").take(2));',
    'const s = "ctx.db.query(\\"notes\\").collect()"; // text only',
  ];
  for (const text of good) assert.deepEqual(findUnindexedQueries([{ file: 'convex/notes/list.ts', text }]), [], text);
  assert.deepEqual(findUnindexedQueries([{ file: 'convex/_generated/server.ts', text: 'db.query("x").collect();' }]), []);
});

test('(SC1 follow-up) the index check follows any variable that holds the database handle', () => {
  const aliased = [
    'export const f = query(async (ctx) => { const store = ctx.db; return store.query("notes").collect(); });',
    'export const f = query(async (ctx) => { const { db: store } = ctx; return store.query("notes").collect(); });',
    'export const f = query(async ({ db: store }) => store.query("notes").collect());',
    'export const f = query(async (ctx) => { let store; store = ctx.db; return store.query("notes").collect(); });',
    'export const f = query(async (ctx) => { const a = ctx.db; const b = a; return b.query("notes").collect(); });',
    'export const f = query(async (ctx) => { const store = (ctx.db as typeof ctx.db)!; return store.query("notes").collect(); });',
    'export const f = query(async (ctx) => { const store = flag ? wrap(ctx.db) : ctx.db; return store.query("notes").collect(); });',
    'export const f = query(async (ctx) => ctx.db.table("notes").query().collect());',
  ];
  for (const text of aliased) assert.equal(findUnindexedQueries([{ file: 'convex/notes/list.ts', text }]).length, 1, text);
  // a query on something that never held the handle is not a database query
  assert.deepEqual(findUnindexedQueries([{ file: 'convex/notes/list.ts', text: 'const store = makeStore(); store.query("notes").collect();' }]), []);
});

test('(SC1 follow-up) a protected-table read needs an index range, a search or a limit', () => {
  const unbounded = [
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status").collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_creation_time").order("desc").collect());',
    'export const f = query(async (ctx) => { const store = ctx.db; return store.query("auditLog").withIndex("by_seq").collect(); });',
    'export const f = query(async (ctx) => ctx.db.query(table).withIndex("by_candidate").collect());',
    'export const f = query(async (ctx) => ctx.db.table("memberships").query().withIndex("by_company").collect());',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect()); // full-read:',
  ];
  for (const text of unbounded) assert.deepEqual(findUnboundedReads([{ file: 'convex/authz/x.ts', text }]), [{ file: 'convex/authz/x.ts', line: 1 }], text);
  const bounded = [
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", (q) => q.eq("status", "approved")).collect());',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq").order("desc").first());',
    'export const f = query(async (ctx) => ctx.db.query("instanceSettings").withIndex("by_creation_time").take(2));',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_creation_time").paginate(opts));',
    'export const f = query(async (ctx) => ctx.db.query("candidateSettings").withIndex("by_user").unique());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withSearchIndex("search_name", (q) => q.search("name", "x")).collect());',
    // not a protected table: an index is enough
    'export const f = query(async (ctx) => ctx.db.query("notes").withIndex("by_creation_time").collect());',
    // an intended full read, marked with its reason on the query line
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect()); // full-read: chain check',
  ];
  for (const text of bounded) assert.deepEqual(findUnboundedReads([{ file: 'convex/authz/x.ts', text }]), [], text);
  // the marker counts only on the query's own line
  const elsewhere = '// full-read: misplaced\nexport const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect());';
  assert.deepEqual(findUnboundedReads([{ file: 'convex/authz/x.ts', text: elsewhere }]), [{ file: 'convex/authz/x.ts', line: 2 }]);
});

test('(RL1 review) an index range must call a range method, and a take must be a literal of at most MAX_TAKE', () => {
  const read = (text) => findUnboundedReads([{ file: 'convex/authz/x.ts', text }]);
  const unbounded = [
    // a callback that never narrows the index is not a range
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", (q) => q).collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", function (q) { return q; }).collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", narrow).collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", (q) => q.order("desc")).collect());',
    // a range method on something other than the callback's own parameter does not count
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", (q) => other.eq("status", "x")).collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", (q) => (keep(other.eq("a", 1)), q)).collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", ({ eq }) => eq("status", "x")).collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", ({ eq }) => "s".eq("status", "x")).collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", () => q.eq("status", "x")).collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", (q) => "q".eq("status", "x")).collect());',
    // a take that is not a small number literal is not a limit
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status").take(limit));',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status").take(1001));',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status").take(1e9));',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status").take(n + 1));',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status").take());',
  ];
  for (const text of unbounded) assert.deepEqual(read(text), [{ file: 'convex/authz/x.ts', line: 1 }], text);
  const bounded = [
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status", (q) => q.eq("status", "approved")).collect());',
    'export const f = query(async (ctx) => ctx.db.query("rateBuckets").withIndex("by_full_at", (q) => q.lte("fullAt", now)).take(n + 1));',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq", (q) => q.gt("seq", 3).lt("seq", 9)).collect());',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq", function (q) { return q.gte("seq", 3); }).collect());',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq", (range) => range.eq("a", 1).lte("seq", 9)).collect());',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq", (q) => (q).eq("a", 1)).collect());',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq", (q) => q!.eq("a", 1)).collect());',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status").take(1000));',
    'export const f = query(async (ctx) => ctx.db.query("companies").withIndex("by_status").take(1));',
  ];
  for (const text of bounded) assert.deepEqual(read(text), [], text);
  assert.equal(MAX_TAKE, 1000);
});

test('(RL1 review) the full-read marker must be a real comment on the query line, not text in a string', () => {
  const read = (text) => findUnboundedReads([{ file: 'convex/authz/x.ts', text }]);
  const notComments = [
    'export const f = query(async (ctx) => [ctx.db.query("auditLog").withIndex("by_seq").collect(), "// full-read: in a string"]);',
    "export const f = query(async (ctx) => [ctx.db.query(\"auditLog\").withIndex(\"by_seq\").collect(), `// full-read: in a template`]);",
    'export const f = query(async (ctx) => [ctx.db.query("auditLog").withIndex("by_seq").collect(), /\\/\\/ full-read: in a regex/]);',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect()); /* full-read: a block comment */',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect()); // note: full-read: not at the start',
    'export const f = query(async (ctx) => ctx.db.query("auditLog").withIndex("by_seq").collect()); // see a.ts // full-read: not at the start',
  ];
  for (const text of notComments) assert.deepEqual(read(text), [{ file: 'convex/authz/x.ts', line: 1 }], text);
  assert.deepEqual(listFullReads([{ file: 'convex/authz/x.ts', text: notComments[0] }]), []);
  // A real comment still counts, after a string that looks like one too, and on a multi-line chain's first line.
  const marked = [
    'export const f = query(async (ctx) => [ctx.db.query("auditLog").withIndex("by_seq").collect(), "x"]); // full-read: the chain check',
    'export const f = query(async (ctx) => ctx.db.query("auditLog") // full-read: the chain check\n  .withIndex("by_seq")\n  .collect());',
  ];
  for (const text of marked) {
    assert.deepEqual(read(text), [], text);
    assert.deepEqual(listFullReads([{ file: 'convex/authz/x.ts', text }]), [{ file: 'convex/authz/x.ts', line: 1, table: 'auditLog', reason: 'the chain check' }], text);
  }
});

test('(RL1 review) a parameter or variable typed as the database is a handle too', () => {
  const typed = [
    'async function f(store: DatabaseReader) { return store.query("notes").collect(); }',
    'const f = async (store: DatabaseWriter) => store.query("notes").collect();',
    'const f = (store: GenericDatabaseReader<DataModel>) => store.query("notes").collect();',
    'const f = (store: server.DatabaseReader) => store.query("notes").collect();',
    'const f = (store: DatabaseReader | null) => store!.query("notes").collect();',
    'let store: DatabaseWriter; store.query("notes").collect();',
  ];
  for (const text of typed) assert.equal(findUnindexedQueries([{ file: 'convex/notes/list.ts', text }]).length, 1, text);
  // QueryCtx["db"] (an indexed access to "db") is the database too.
  for (const text of [
    'const f = (store: QueryCtx["db"]) => store.query("notes").collect();',
    "const f = (store: MutationCtx['db']) => store.query(\"notes\").collect();",
  ]) assert.equal(findUnindexedQueries([{ file: 'convex/notes/list.ts', text }]).length, 1, text);
  for (const other of ['auth', 'storage', 'scheduler']) {
    assert.deepEqual(findUnindexedQueries([{ file: 'convex/notes/list.ts', text: `const f = (store: QueryCtx["${other}"]) => store.query("notes").collect();` }]), [], other);
  }
  // KNOWN GAP, pinned: a local type alias is not followed. A handle typed through one is missed; review catches it.
  assert.deepEqual(findUnindexedQueries([{ file: 'convex/notes/list.ts', text: 'type Reader = DatabaseReader;\nconst f = (store: Reader) => store.query("notes").collect();' }]), []);
  // Another type is not the database.
  assert.deepEqual(findUnindexedQueries([{ file: 'convex/notes/list.ts', text: 'const f = (store: SearchClient) => store.query("notes").collect();' }]), []);
});

test('(SC1 follow-up) every protected-table read in convex/ is bounded or a listed full read', async () => {
  const files = await convexFiles(path.join(repo, 'convex'));
  const sources = await Promise.all(files.map(async (file) => ({ file: path.relative(repo, file), text: await readFile(file, 'utf8') })));
  assert.deepEqual(findUnboundedReads(sources), []);
  // A new full read changes this list, so it shows up in review.
  assert.deepEqual(listFullReads(sources).map(({ file, table }) => `${file} ${table}`).sort(), [
    'convex/authz/logs.ts accessLog',
    'convex/authz/logs.ts auditLog',
    'convex/authz/migrations.ts migrations',
    'convex/authz/operatorCompanies.ts companies',
  ]);
  for (const read of listFullReads(sources)) assert.ok(read.reason.length >= 10, `${read.file}:${read.line} needs a real reason`);
});
