import { companyNameKey } from "@truthboard/core";
import { realIssuerConfigured } from "../identity/authProviders";
import { isLoopbackUrl } from "./e2eSeed";
import type { DatabaseWriter } from "../_generated/server";
import type { Migration } from "./migrations";

type Env = Record<string, string | undefined>;

/**
 * (SC1 follow-up) A TEST-ONLY migration, so the CI run-twice step runs something real. It is registered only on a
 * deployment that opts in with TRUTHBOARD_MIGRATION_SMOKE=1, is local (loopback cloud URL) and has no real issuer
 * (`registry` in migrations.ts); the production registry never includes it. It backfills `companies.createdAt` (J1,
 * optional) from the row's creation time where missing: idempotent, because a row with a value is left alone. (It
 * backfilled `nameKey` until J1 made that field required.)
 */
export const SMOKE_MIGRATION: Migration = {
  id: "9999-12-31-99-ci-smoke-company-created-at",
  description: "TEST ONLY: set the missing creation time of each company (CI run-twice smoke migration).",
  batchSize: 2,
  async batch({ db }, { cursor, batchSize, dryRun }) {
    const page = await db.query("companies").withIndex("by_creation_time").paginate({ cursor, numItems: batchSize });
    let changed = 0;
    for (const company of page.page) {
      if (company.createdAt !== undefined) continue;
      changed += 1;
      if (!dryRun) await db.patch(company._id, { createdAt: company._creationTime });
    }
    return { cursor: page.continueCursor, done: page.isDone, changed };
  },
};

/** Fail closed: the exact opt-in value, a loopback deployment URL, and no real identity issuer. */
export function smokeMigrationEnabled(env: Env): boolean {
  return env.TRUTHBOARD_MIGRATION_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);
}

/** The companies scripts/ci/migrations-twice.sh imports for the smoke migration to change (kept in step with it). */
export const SMOKE_COMPANY_NAMES = ["Smoke One", "Smoke Two", "Smoke Three"] as const;
export const SMOKE_WEBSITE = "https://smoke.example";

/**
 * Deletes the smoke companies (by name key, name and smoke website; every company has a name key since J1), so the
 * script can import them afresh on a deployment it already ran on. Touches no other company. Returns how many it deleted.
 */
export async function deleteSmokeCompanies(db: DatabaseWriter): Promise<number> {
  let deleted = 0;
  for (const name of SMOKE_COMPANY_NAMES) {
    const rows = await db.query("companies").withIndex("by_name_key", (q) => q.eq("nameKey", companyNameKey(name))).take(1000);
    for (const company of rows) {
      if (company.name !== name || company.website !== SMOKE_WEBSITE) continue;
      await db.delete(company._id);
      deleted += 1;
    }
  }
  return deleted;
}
