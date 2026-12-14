import { companyNameKey } from "@truthboard/core";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import * as migrations from "./migrations";
import { checkRegistry, MIGRATIONS, MIGRATION_ID, registry, resetDryRun, runStep, runToEnd, type Migration, type MigrationBatchResult } from "./migrations";
import { REAL_ISSUER_ENV } from "../identity/authProviders";
import { appendAccess } from "./logs";
import { INSTANCE_DEFAULT_MODE_MIGRATION } from "./instance";
import { SMOKE_COMPANY_NAMES, SMOKE_MIGRATION, SMOKE_WEBSITE } from "./migrationSmoke";
import { buildWorld } from "./world.test-helper";
import { jobRowFields, starterDraft } from "./employerJobs";

type World = Awaited<ReturnType<typeof buildWorld>>;

/** A fixture: lower-cases company websites. Idempotent: a website already in lower case is left alone and not counted. */
const lowerWebsites: Migration = {
  id: "2026-12-14-01-lower-case-websites",
  description: "Lower-case every company website (test fixture).",
  batchSize: 2,
  async batch({ db }, { cursor, batchSize, dryRun }) {
    const page = await db.query("companies").withIndex("by_creation_time").paginate({ cursor, numItems: batchSize });
    let changed = 0;
    for (const company of page.page) {
      const lower = company.website.toLowerCase();
      if (lower === company.website) continue;
      changed += 1;
      if (!dryRun) await db.patch(company._id, { website: lower });
    }
    return { cursor: page.continueCursor, done: page.isDone, changed };
  },
};

/** A second fixture over a different table, so "every migration" means more than one. */
const closeDraftJobs: Migration = {
  id: "2026-12-14-02-close-draft-jobs",
  description: "Close every draft job (test fixture).",
  async batch({ db }, { cursor, batchSize, dryRun }) {
    const page = await db.query("jobs").withIndex("by_creation_time").paginate({ cursor, numItems: batchSize });
    let changed = 0;
    for (const job of page.page) {
      if (job.status !== "draft") continue;
      changed += 1;
      if (!dryRun) await db.patch(job._id, { status: "closed" });
    }
    return { cursor: page.continueCursor, done: page.isDone, changed };
  },
};

const FIXTURES = [lowerWebsites, closeDraftJobs] as const;

async function seed(w: World) {
  return w.t.run(async (ctx) => {
    const ids: Id<"companies">[] = [];
    for (const site of ["https://ONE.example", "https://two.example", "https://Three.example", "https://FOUR.example", "https://five.example"]) {
      ids.push(await ctx.db.insert("companies", { name: "Seed", nameKey: "seed", website: site, domainVerified: false, status: "unreviewed", revealQuota: 0 }));
    }
    await ctx.db.insert("jobs", { companyId: ids[0]!, status: "draft", ...jobRowFields(starterDraft("Test job"), 1) });
    await ctx.db.insert("jobs", { companyId: ids[1]!, status: "draft", ...jobRowFields(starterDraft("Test job"), 1) });
    return ids;
  });
}

const step = (w: World, registry: readonly Migration[], id: string, dryRun: boolean) =>
  w.t.run((ctx) => runStep(ctx, registry, id, dryRun));
/** A whole run, as the `run` action does it: a new dry run first resets its record. */
const toEnd = async (w: World, registry: readonly Migration[], id: string, dryRun: boolean) => {
  if (dryRun) await w.t.run((ctx) => resetDryRun(ctx, id));
  return runToEnd(() => step(w, registry, id, dryRun));
};
const snapshot = (w: World) =>
  w.t.run(async (ctx) => ({
    companies: (await ctx.db.query("companies").collect()).map(({ _id, website, nameKey }) => ({ _id, website, nameKey })),
    jobs: (await ctx.db.query("jobs").collect()).map(({ _id, status }) => ({ _id, status })),
  }));
const records = (w: World) => w.t.run((ctx) => ctx.db.query("migrations").collect());
const audit = (w: World) => w.t.run((ctx) => ctx.db.query("auditLog").collect());
/** Settles the promise and asserts the refusal code, so a promise that resolves fails as an assertion. */
const expectCode = async (promise: Promise<unknown>, code: string) => {
  const outcome = await promise.then(
    () => "resolved",
    (error: unknown) => (error as { data?: unknown }).data ?? String(error),
  );
  expect(outcome).toBe(code);
};

describe("(SC1) migration registry", () => {
  it("the production registry is well formed: versioned ids, unique, oldest first", () => {
    expect(() => checkRegistry(MIGRATIONS)).not.toThrow();
    expect(() => checkRegistry(FIXTURES)).not.toThrow();
    for (const m of MIGRATIONS) expect(m.id).toMatch(MIGRATION_ID);
  });

  it("refuses a malformed id, a duplicate, an out-of-order registry and an out-of-range batch size", () => {
    const like = (over: Partial<Migration>): Migration => ({ ...lowerWebsites, ...over });
    expect(() => checkRegistry([like({ id: `2026-12-14-01-${"a".repeat(migrations.MAX_ID_LENGTH - 13)}` })])).toThrow("migration_invalid_id");
    expect(() => checkRegistry([like({ id: `2026-12-14-01-${"a".repeat(migrations.MAX_ID_LENGTH - 14)}` })])).not.toThrow();
    for (const id of ["lower-case", "2026-12-14-lower", "2026-13-01-01-x", "2026-12-32-01-x", "2026-12-14-01-Upper", "2026-12-14-01-a_b", "2026-12-14-01-", "2026-12-14-1-x", " 2026-12-14-01-x"]) {
      expect(() => checkRegistry([like({ id })]), id).toThrow("migration_invalid_id");
    }
    expect(() => checkRegistry([lowerWebsites, lowerWebsites])).toThrow("migration_duplicate_id");
    expect(() => checkRegistry([closeDraftJobs, lowerWebsites])).toThrow("migration_out_of_order");
    for (const batchSize of [0, -1, 1.5, migrations.MAX_BATCH_SIZE + 1, Number.NaN]) {
      expect(() => checkRegistry([like({ batchSize })]), String(batchSize)).toThrow("migration_invalid_batch_size");
    }
    expect(() => checkRegistry([like({ batchSize: migrations.MAX_BATCH_SIZE })])).not.toThrow();
    expect(() => checkRegistry([like({ batchSize: 1 })])).not.toThrow();
  });

  it("a step refuses an unknown id, and refuses to run from a malformed registry", async () => {
    const w = await buildWorld();
    await expectCode(step(w, FIXTURES, "2026-12-14-09-nope", false), "unknown_migration");
    await expectCode(step(w, [closeDraftJobs, lowerWebsites], lowerWebsites.id, false), "migration_out_of_order");
    expect(await records(w)).toEqual([]);
  });
});

describe("(SC1) every migration runs twice on a seeded world and changes nothing the second time", () => {
  it.each([...MIGRATIONS, ...FIXTURES, SMOKE_MIGRATION].map((m) => [m.id, m] as const))("%s", async (_id, migration) => {
    const w = await buildWorld();
    await seed(w);
    const registry = MIGRATIONS.includes(migration) ? MIGRATIONS : migration === SMOKE_MIGRATION ? [SMOKE_MIGRATION] : FIXTURES;
    await toEnd(w, registry, migration.id, false);
    const after = await snapshot(w);
    // A second real run of a finished migration is skipped: no batch, no change.
    expect(await toEnd(w, registry, migration.id, false)).toMatchObject({ skipped: true, changed: 0 });
    // Forget the record and run it again from scratch: idempotent, so nothing changes.
    await w.t.run(async (ctx) => {
      for (const row of await ctx.db.query("migrations").collect()) await ctx.db.delete(row._id);
    });
    expect(await toEnd(w, registry, migration.id, false)).toMatchObject({ skipped: false, changed: 0 });
    expect(await snapshot(w)).toEqual(after);
    // And a dry run after it reports nothing left to do.
    expect(await toEnd(w, registry, migration.id, true)).toMatchObject({ changed: 0 });
  });
});

describe("(SC1) dry run, resume, record and audit", () => {
  it("a dry run reports what would change and changes nothing; the real run then changes exactly that", async () => {
    const w = await buildWorld();
    await seed(w);
    const before = await snapshot(w);
    expect(await toEnd(w, FIXTURES, lowerWebsites.id, true)).toEqual({ skipped: false, batches: 4, changed: 3 });
    expect(await snapshot(w)).toEqual(before);
    expect(await toEnd(w, FIXTURES, lowerWebsites.id, false)).toEqual({ skipped: false, batches: 4, changed: 3 });
    const websites = (await snapshot(w)).companies.map((c) => c.website);
    expect(websites.every((site) => site === site.toLowerCase())).toBe(true);
    expect(websites).toContain("https://one.example");
  });

  it("a dry run's database refuses every write, so a migration that ignores dryRun fails and writes nothing", async () => {
    const careless: Migration = {
      id: "2026-12-14-03-careless",
      description: "Writes even in a dry run (test fixture).",
      async batch({ db }) {
        const first = await db.query("companies").withIndex("by_creation_time").first();
        await db.patch(first!._id, { website: "https://changed.example" });
        return { cursor: null, done: true, changed: 1 };
      },
    };
    const writes: ((db: MutationCtx["db"], id: Id<"companies">) => Promise<unknown>)[] = [
      (db, id) => db.patch(id, { website: "x" }),
      (db, id) => db.replace(id, { name: "x", nameKey: "x", website: "x", domainVerified: false, status: "unreviewed", revealQuota: 0 }),
      (db, id) => db.delete(id),
      (db) => db.insert("companies", { name: "x", nameKey: "x", website: "x", domainVerified: false, status: "unreviewed", revealQuota: 0 }),
    ];
    const w = await buildWorld();
    await seed(w);
    const before = await snapshot(w);
    await expectCode(step(w, [careless], careless.id, true), "dry_run_write");
    for (const [index, write] of writes.entries()) {
      const each: Migration = {
        id: `2026-12-14-0${4 + index}-write`,
        description: "One write in a dry run (test fixture).",
        async batch({ db }) {
          const first = await db.query("companies").withIndex("by_creation_time").first();
          await write(db, first!._id);
          return { cursor: null, done: true, changed: 1 };
        },
      };
      await expectCode(step(w, [each], each.id, true), "dry_run_write");
    }
    // Only the documented reads exist: no table writer, nothing else to reach the database through.
    const shape: Migration = {
      id: "2026-12-14-08-shape",
      description: "Looks at the dry-run handle (test fixture).",
      async batch({ db }) {
        expect(Object.keys(db).sort()).toEqual(["delete", "get", "insert", "normalizeId", "patch", "query", "replace", "system"]);
        expect(Object.isFrozen(db)).toBe(true);
        return { cursor: null, done: true, changed: 0 };
      },
    };
    await step(w, [shape], shape.id, true);
    expect(await snapshot(w)).toEqual(before);
    // The real run of the careless migration does write.
    await step(w, [careless], careless.id, false);
    expect((await snapshot(w)).companies.some((c) => c.website === "https://changed.example")).toBe(true);
  });

  it("each batch is recorded with its cursor, so a stopped run resumes where it stopped and changes each row once", async () => {
    const w = await buildWorld();
    await seed(w);
    const first = await step(w, FIXTURES, lowerWebsites.id, false);
    expect(first).toEqual({ done: false, skipped: false, batches: 1, changed: 0 });
    let [row] = await records(w);
    expect(row).toMatchObject({ migrationId: lowerWebsites.id, dryRun: false, status: "running", batches: 1, changed: 0, finished: null });
    expect(row!.cursor).toEqual(expect.any(String));
    // The first page holds the world's two companies, already lower case; the next holds "ONE" and "two".
    expect(await step(w, FIXTURES, lowerWebsites.id, false)).toEqual({ done: false, skipped: false, batches: 2, changed: 1 });
    // A new run (a new action, say) picks up from the recorded cursor: "Three" and "FOUR", then "five".
    const rest = await toEnd(w, FIXTURES, lowerWebsites.id, false);
    expect(rest).toEqual({ skipped: false, batches: 2, changed: 2 });
    [row] = await records(w);
    expect(row).toMatchObject({ status: "done", batches: 4, changed: 3, cursor: expect.any(String) });
    expect(row!.finished).toEqual(expect.any(Number));
    expect(row!.started).toBeLessThanOrEqual(row!.finished!);
  });

  it("dry runs and real runs are recorded apart, and a new dry run starts again from the beginning", async () => {
    const w = await buildWorld();
    await seed(w);
    await toEnd(w, FIXTURES, lowerWebsites.id, true);
    // A finished dry run is stale once data changes; a second dry run is not skipped and counts again.
    expect(await toEnd(w, FIXTURES, lowerWebsites.id, true)).toEqual({ skipped: false, batches: 4, changed: 3 });
    expect((await records(w)).map((r) => [r.dryRun, r.status, r.changed])).toEqual([[true, "done", 3]]);
    await toEnd(w, FIXTURES, lowerWebsites.id, false);
    const rows = await records(w);
    expect(rows.map((r) => [r.dryRun, r.status, r.changed]).sort()).toEqual([[false, "done", 3], [true, "done", 3]]);
  });

  it("a new dry run resets an interrupted one, so it reports the full count", async () => {
    const w = await buildWorld();
    await seed(w);
    // Interrupted after two of four batches (one change seen so far).
    await w.t.run((ctx) => resetDryRun(ctx, lowerWebsites.id));
    await step(w, FIXTURES, lowerWebsites.id, true);
    await step(w, FIXTURES, lowerWebsites.id, true);
    expect((await records(w))[0]).toMatchObject({ dryRun: true, status: "running", batches: 2, changed: 1 });
    // A failed dry run is reset too.
    await w.t.run((ctx) => migrations.recordFailure(ctx, lowerWebsites.id, true));
    expect(await toEnd(w, FIXTURES, lowerWebsites.id, true)).toEqual({ skipped: false, batches: 4, changed: 3 });
    expect((await records(w))[0]).toMatchObject({ dryRun: true, status: "done", batches: 4, changed: 3 });
    // Resetting touches only the dry-run record.
    await toEnd(w, FIXTURES, lowerWebsites.id, false);
    await w.t.run((ctx) => resetDryRun(ctx, lowerWebsites.id));
    expect((await records(w)).map((r) => [r.dryRun, r.status, r.cursor, r.batches, r.changed])).toEqual([
      [true, "running", null, 0, 0],
      [false, "done", expect.any(String), 4, 3],
    ]);
  });

  it("a real run's database refuses writes to the logs and the migration record; other tables are written", async () => {
    const w = await buildWorld();
    await seed(w);
    await w.t.run(async (ctx) => {
      await ctx.db.insert("migrations", { migrationId: "x", dryRun: false, status: "done", started: 1, finished: 1, batches: 1, changed: 0, cursor: null });
    });
    // An audit entry and an access entry to aim at.
    await toEnd(w, FIXTURES, closeDraftJobs.id, false);
    const ids = await w.t.run(async (ctx) => ({
      audit: (await ctx.db.query("auditLog").collect())[0]!._id,
      record: (await ctx.db.query("migrations").collect())[0]!._id,
    }));
    const access = await w.t.run(async (ctx) => {
      await appendAccess(ctx, { candidateId: w.ids.candidate, actorId: w.ids.recruiter, kind: "reveal" });
      return (await ctx.db.query("accessLog").collect())[0]!._id;
    });
    type Write = (db: MutationCtx["db"]) => Promise<unknown>;
    const refused: [string, Write][] = [
      ["insert auditLog", (db) => db.insert("auditLog", { seq: 99, at: 1, actorId: "system", action: "x", targetKind: "x", targetId: "x", prevHash: "x", hash: "x" })],
      ["insert accessLog", (db) => db.insert("accessLog", { seq: 99, at: 1, candidateId: w.ids.candidate, actorId: w.ids.recruiter, kind: "reveal", prevHash: "x", hash: "x" })],
      ["insert migrations", (db) => db.insert("migrations", { migrationId: "y", dryRun: false, status: "done", started: 1, finished: 1, batches: 1, changed: 0, cursor: null })],
      ["patch auditLog", (db) => db.patch(ids.audit, { action: "edited" })],
      ["patch auditLog by table", (db) => db.patch("auditLog", ids.audit, { action: "edited" })],
      ["replace auditLog", (db) => db.replace(ids.audit, { seq: 1, at: 1, actorId: "system", action: "x", targetKind: "x", targetId: "x", prevHash: "x", hash: "x" })],
      ["delete accessLog", (db) => db.delete(access)],
      ["delete accessLog by table", (db) => db.delete("accessLog", access)],
      ["patch migrations", (db) => db.patch(ids.record, { status: "failed" })],
      ["delete migrations by table", (db) => db.delete("migrations", ids.record)],
    ];
    const before = await w.t.run(async (ctx) => ({
      audit: await ctx.db.query("auditLog").collect(),
      access: await ctx.db.query("accessLog").collect(),
      records: await ctx.db.query("migrations").collect(),
    }));
    for (const [index, [label, write]] of refused.entries()) {
      const m: Migration = {
        id: `2026-12-14-${String(20 + index).padStart(2, "0")}-refused`,
        description: label,
        async batch({ db }) {
          await write(db);
          return { cursor: null, done: true, changed: 1 };
        },
      };
      await expectCode(step(w, [m], m.id, false).then(() => "wrote"), "migration_write_refused");
    }
    const after = await w.t.run(async (ctx) => ({
      audit: await ctx.db.query("auditLog").collect(),
      access: await ctx.db.query("accessLog").collect(),
      records: await ctx.db.query("migrations").collect(),
    }));
    expect(after).toEqual(before);
    // The same handle writes ordinary tables, in both call forms, and has only the documented members.
    const allowed: Migration = {
      id: "2026-12-14-40-allowed",
      description: "Writes a company (test fixture).",
      async batch({ db }) {
        expect(Object.keys(db).sort()).toEqual(["delete", "get", "insert", "normalizeId", "patch", "query", "replace", "system"]);
        expect(Object.isFrozen(db)).toBe(true);
        const id = await db.insert("companies", { name: "Allowed", nameKey: "allowed", website: "https://allowed.example", domainVerified: false, status: "unreviewed", revealQuota: 0 });
        await db.patch(id, { website: "https://allowed.example/a" });
        await db.patch("companies", id, { revealQuota: 1 });
        return { cursor: null, done: true, changed: 1 };
      },
    };
    await step(w, [allowed], allowed.id, false);
    const company = await w.t.run(async (ctx) => (await ctx.db.query("companies").collect()).find((c) => c.name === "Allowed"));
    expect(company).toMatchObject({ website: "https://allowed.example/a", revealQuota: 1 });
  });

  it("a finished real run writes one audit entry as the system; a dry run and a skipped run write none", async () => {
    const w = await buildWorld();
    await seed(w);
    await toEnd(w, FIXTURES, lowerWebsites.id, true);
    expect(await audit(w)).toEqual([]);
    await toEnd(w, FIXTURES, lowerWebsites.id, false);
    await toEnd(w, FIXTURES, lowerWebsites.id, false);
    const log = await audit(w);
    expect(log.map(({ actorId, action, targetKind, targetId, reason }) => ({ actorId, action, targetKind, targetId, reason }))).toEqual([
      {
        actorId: "system",
        action: "migration.done",
        targetKind: "migration",
        targetId: lowerWebsites.id,
        // name, version and the run's total change count (3 over four batches, not the last batch's 0)
        reason: "version 2026-12-14-01; name lower-case-websites; changed 3",
      },
    ]);
  });

  it("a batch that is not done must move the cursor, and must return a sane result", async () => {
    const stuck = (result: MigrationBatchResult): Migration => ({
      id: "2026-12-14-09-stuck",
      description: "Returns a fixed result (test fixture).",
      batch: async () => result,
    });
    const w = await buildWorld();
    await expectCode(step(w, [stuck({ cursor: null, done: false, changed: 0 })], "2026-12-14-09-stuck", false), "migration_no_progress");
    for (const bad of [
      { cursor: "c", done: false, changed: -1 },
      { cursor: "c", done: false, changed: 0.5 },
      { cursor: "c", done: false, changed: Number.NaN },
      { cursor: 7, done: false, changed: 0 },
      { cursor: "c", done: "no", changed: 0 },
    ]) {
      await expectCode(step(w, [stuck(bad as unknown as MigrationBatchResult)], "2026-12-14-09-stuck", false), "migration_invalid_result");
    }
    // A cursor that repeats the one it started from is no progress either.
    let calls = 0;
    const repeats: Migration = {
      id: "2026-12-14-10-repeats",
      description: "Returns the same cursor twice (test fixture).",
      batch: async ({ db }, { cursor }) => {
        calls += 1;
        if (calls === 1) return { cursor: "same", done: false, changed: 0 };
        expect(cursor).toBe("same");
        expect(await db.query("companies").withIndex("by_creation_time").first()).not.toBeNull();
        return { cursor: "same", done: false, changed: 0 };
      },
    };
    await step(w, [repeats], repeats.id, false);
    await expectCode(step(w, [repeats], repeats.id, false), "migration_no_progress");
    expect((await records(w)).map((r) => [r.migrationId, r.batches])).toEqual([[repeats.id, 1]]);
  });

  it("a failed run is recorded as failed and resumes from its last recorded batch", async () => {
    const w = await buildWorld();
    await seed(w);
    await step(w, FIXTURES, lowerWebsites.id, false);
    await w.t.run((ctx) => migrations.recordFailure(ctx, lowerWebsites.id, false));
    expect((await records(w))[0]).toMatchObject({ status: "failed", batches: 1 });
    expect(await toEnd(w, FIXTURES, lowerWebsites.id, false)).toEqual({ skipped: false, batches: 3, changed: 3 });
    expect((await records(w))[0]).toMatchObject({ status: "done", batches: 4 });
    // A failure that happened before any batch was recorded still leaves a record; a finished run is never marked failed.
    await w.t.run((ctx) => migrations.recordFailure(ctx, closeDraftJobs.id, false));
    await w.t.run((ctx) => migrations.recordFailure(ctx, lowerWebsites.id, false));
    const byId = Object.fromEntries((await records(w)).map((r) => [r.migrationId, [r.dryRun, r.status]]));
    expect(byId).toEqual({ [lowerWebsites.id]: [false, "done"], [closeDraftJobs.id]: [false, "failed"] });
    // A dry run's failure is recorded as a dry run.
    await w.t.run((ctx) => migrations.recordFailure(ctx, closeDraftJobs.id, true));
    expect((await records(w)).map((r) => [r.migrationId, r.dryRun, r.status])).toEqual([
      [lowerWebsites.id, false, "done"],
      [closeDraftJobs.id, false, "failed"],
      [closeDraftJobs.id, true, "failed"],
    ]);
  });

  it("runToEnd stops a run that never finishes", async () => {
    let n = 0;
    await expect(runToEnd(async () => ({ done: false, skipped: false, batches: ++n, changed: 0 }), 5)).rejects.toMatchObject({ data: "migration_too_many_batches" });
    expect(n).toBe(5);
  });
});

describe("(SC1) the migration functions are internal and run the production registry", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("no migration function can be called by a client", () => {
    for (const name of ["step", "startDryRun", "markFailed", "run", "runAll", "status", "resetSmoke"] as const) {
      const fn = migrations[name] as unknown as { isInternal?: boolean; isPublic?: boolean };
      expect(fn.isInternal, name).toBe(true);
      expect(fn.isPublic, name).not.toBe(true);
    }
  });

  it("status lists every record, oldest first, with ids, counts and times only", async () => {
    const w = await buildWorld();
    await seed(w);
    await toEnd(w, FIXTURES, lowerWebsites.id, true);
    await toEnd(w, FIXTURES, lowerWebsites.id, false);
    await step(w, FIXTURES, closeDraftJobs.id, false);
    const status = await w.t.query(internal.authz.migrations.status, {});
    expect(status.map((r) => [r.migrationId, r.dryRun, r.status, r.batches, r.changed])).toEqual([
      [lowerWebsites.id, true, "done", 4, 3],
      [lowerWebsites.id, false, "done", 4, 3],
      [closeDraftJobs.id, false, "done", 1, 2],
    ]);
    for (const row of status) {
      expect(Object.keys(row).sort()).toEqual(["batches", "changed", "dryRun", "finished", "migrationId", "started", "status"]);
    }
  });

  it("the smoke migration is registered only on a local deployment that opts in, with no real issuer", () => {
    const local = { TRUTHBOARD_MIGRATION_SMOKE: "1", CONVEX_CLOUD_URL: "http://127.0.0.1:3210" };
    expect(registry({})).toEqual(MIGRATIONS);
    expect(registry(local)).toEqual([...MIGRATIONS, SMOKE_MIGRATION]);
    expect(() => checkRegistry(registry(local))).not.toThrow();
    for (const env of [
      { ...local, TRUTHBOARD_MIGRATION_SMOKE: "true" },
      { ...local, TRUTHBOARD_MIGRATION_SMOKE: undefined },
      { ...local, CONVEX_CLOUD_URL: "https://happy-animal-123.convex.cloud" },
      { ...local, CONVEX_CLOUD_URL: undefined },
      { ...local, [REAL_ISSUER_ENV]: "https://issuer.example.com" },
    ]) {
      expect(registry(env), JSON.stringify(env)).toEqual(MIGRATIONS);
    }
    // The smoke migration sorts after every real one, so it never runs before them.
    for (const m of MIGRATIONS) expect(m.id < SMOKE_MIGRATION.id).toBe(true);
  });

  it("the smoke migration backfills missing company creation times, and only those", async () => {
    const w = await buildWorld();
    const ids = await seed(w);
    await w.t.run((ctx) => ctx.db.patch(ids[0]!, { createdAt: 42 }));
    // The world's two companies and four of the five seeded ones have none.
    expect(await toEnd(w, [SMOKE_MIGRATION], SMOKE_MIGRATION.id, false)).toMatchObject({ changed: 6 });
    const companies = await w.t.run((ctx) => ctx.db.query("companies").collect());
    for (const c of companies) expect(c.createdAt).toBe(c._id === ids[0] ? 42 : c._creationTime);
  });

  it("the run action resets a dry run first, and runs the smoke migration where it is registered", async () => {
    vi.stubEnv("TRUTHBOARD_MIGRATION_SMOKE", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    const w = await buildWorld();
    await seed(w);
    // An interrupted dry run: two batches recorded, four of the seven changes already counted. Resuming would report 3.
    await w.t.mutation(internal.authz.migrations.startDryRun, { migrationId: SMOKE_MIGRATION.id });
    await w.t.mutation(internal.authz.migrations.step, { migrationId: SMOKE_MIGRATION.id, dryRun: true });
    await w.t.mutation(internal.authz.migrations.step, { migrationId: SMOKE_MIGRATION.id, dryRun: true });
    const dry = await w.t.action(internal.authz.migrations.run, { migrationId: SMOKE_MIGRATION.id, dryRun: true });
    expect(dry).toMatchObject({ skipped: false, changed: 7 });
    const all = await w.t.action(internal.authz.migrations.runAll, { dryRun: false });
    // The production registry runs first (IN1's default mode: this world has no setting yet), then the smoke migration.
    expect(all).toEqual([
      { migrationId: INSTANCE_DEFAULT_MODE_MIGRATION.id, skipped: false, batches: 1, changed: 1 },
      { migrationId: SMOKE_MIGRATION.id, skipped: false, batches: expect.any(Number), changed: 7 },
    ]);
    const after = await w.t.action(internal.authz.migrations.runAll, { dryRun: true });
    expect(after).toEqual([
      { migrationId: INSTANCE_DEFAULT_MODE_MIGRATION.id, skipped: false, batches: 1, changed: 0 },
      { migrationId: SMOKE_MIGRATION.id, skipped: false, batches: expect.any(Number), changed: 0 },
    ]);
    vi.unstubAllEnvs();
    await expectCode(w.t.mutation(internal.authz.migrations.startDryRun, { migrationId: SMOKE_MIGRATION.id }), "unknown_migration");
  });

  it("resetSmoke lets the run-twice script run again on the same deployment, touching nothing else", async () => {
    vi.stubEnv("TRUTHBOARD_MIGRATION_SMOKE", "1");
    vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
    const w = await buildWorld();
    const base = { domainVerified: false, status: "unreviewed" as const, revealQuota: 0 };
    // Only the smoke rows lack a creation time (what the smoke migration backfills): every other company has one.
    await w.t.run(async (ctx) => { for (const c of await ctx.db.query("companies").collect()) await ctx.db.patch(c._id, { createdAt: 1 }); });
    const others = { ...base, createdAt: 1 };
    const importSmoke = () => w.t.run(async (ctx) => {
      for (const name of SMOKE_COMPANY_NAMES) await ctx.db.insert("companies", { name, nameKey: companyNameKey(name), website: SMOKE_WEBSITE, ...base });
    });
    const smokeRows = () => w.t.run(async (ctx) => (await ctx.db.query("companies").collect()).filter((c) => c.website === SMOKE_WEBSITE && (SMOKE_COMPANY_NAMES as readonly string[]).includes(c.name)));
    // Lookalikes the reset must keep: a smoke name on another website, another name on the smoke website, a name with
    // a smoke name's key but not its exact name, and another migration's record.
    const kept = await w.t.run(async (ctx) => [
      await ctx.db.insert("companies", { name: "SMOKE  one", nameKey: companyNameKey("SMOKE  one"), website: SMOKE_WEBSITE, ...others }),
      await ctx.db.insert("companies", { name: "Smoke One", nameKey: companyNameKey("Smoke One"), website: "https://real.example", ...others }),
      await ctx.db.insert("companies", { name: "Smoke Four", nameKey: companyNameKey("Smoke Four"), website: SMOKE_WEBSITE, ...others }),
      await ctx.db.insert("migrations", { migrationId: "2026-12-14-01-other", dryRun: false, status: "done", started: 1, finished: 2, batches: 1, changed: 0, cursor: null }),
    ]);
    const reset = () => w.t.mutation(internal.authz.migrations.resetSmoke, {});
    const changed = async (dryRun: boolean) => (await w.t.action(internal.authz.migrations.runAll, { dryRun })).find((r) => r.migrationId === SMOKE_MIGRATION.id)!;

    await importSmoke();
    expect(await changed(true)).toMatchObject({ skipped: false, changed: 3 });
    expect(await changed(false)).toMatchObject({ skipped: false, changed: 3 });
    expect(await changed(false)).toMatchObject({ skipped: true, changed: 0 });
    // Second script run on the same deployment: reset, import afresh, and the first run changes them again.
    expect(await reset()).toEqual({ records: 2, companies: 3 });
    await importSmoke();
    expect((await smokeRows()).length).toBe(3);
    expect(await changed(true)).toMatchObject({ skipped: false, changed: 3 });
    expect(await changed(false)).toMatchObject({ skipped: false, changed: 3 });
    // A run that stopped after its import (rows not migrated yet) is reset too, and nothing is imported twice.
    expect(await reset()).toEqual({ records: 2, companies: 3 });
    await importSmoke();
    kept.push(await w.t.run((ctx) => ctx.db.insert("companies", { name: "Smoke Five", nameKey: companyNameKey("Smoke Five"), website: SMOKE_WEBSITE, ...others })));
    expect(await reset()).toEqual({ records: 0, companies: 3 });
    expect(await smokeRows()).toEqual([]);
    expect(await w.t.run(async (ctx) => Promise.all(kept.map((id) => ctx.db.get(id))))).not.toContain(null);

    vi.unstubAllEnvs();
    await importSmoke();
    await expectCode(reset(), "migration_smoke_disabled");
    expect((await smokeRows()).length).toBe(3);
  });

  it("the run-twice script imports exactly the smoke companies the reset deletes", () => {
    const script = readFileSync(new URL("../../scripts/ci/migrations-twice.sh", import.meta.url), "utf8");
    const names = /for name in ((?:"[^"]+" ?)+); do/.exec(script)![1]!.match(/"([^"]+)"/g)!.map((n) => n.slice(1, -1));
    expect(names).toEqual([...SMOKE_COMPANY_NAMES]);
    expect(script).toContain(`"website":"${SMOKE_WEBSITE}"`);
    expect(script.indexOf("authz/migrations:resetSmoke")).toBeGreaterThan(-1);
    expect(script.indexOf("authz/migrations:resetSmoke")).toBeLessThan(script.indexOf("npx convex import"));
  });

  it("runAll runs every registered migration, dry run and real, and status lists the records", async () => {
    const w = await buildWorld();
    const dry = await w.t.action(internal.authz.migrations.runAll, { dryRun: true });
    expect(dry.map((r) => r.migrationId)).toEqual(MIGRATIONS.map((m) => m.id));
    const real = await w.t.action(internal.authz.migrations.runAll, { dryRun: false });
    expect(real.map((r) => r.migrationId)).toEqual(MIGRATIONS.map((m) => m.id));
    const again = await w.t.action(internal.authz.migrations.runAll, { dryRun: false });
    for (const r of again) expect(r).toMatchObject({ skipped: true, changed: 0 });
    const status = await w.t.query(internal.authz.migrations.status, {});
    expect(status.length).toBe(MIGRATIONS.length * 2);
    await expectCode(w.t.action(internal.authz.migrations.run, { migrationId: "2026-12-14-99-unknown", dryRun: false }), "unknown_migration");
    await expectCode(w.t.mutation(internal.authz.migrations.step, { migrationId: "2026-12-14-99-unknown", dryRun: true }), "unknown_migration");
  });
});
