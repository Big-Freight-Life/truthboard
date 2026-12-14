import { companyNameKey } from "@truthboard/core";
import { realIssuerConfigured } from "../identity/authProviders";
import { isLoopbackUrl } from "./e2eSeed";
import type { Migration } from "./migrations";

type Env = Record<string, string | undefined>;

/**
 * (SC1 follow-up) A TEST-ONLY migration, so the CI run-twice step runs something real. It is registered only on a
 * deployment that opts in with TRUTHBOARD_MIGRATION_SMOKE=1, is local (loopback cloud URL) and has no real issuer
 * (`registry` in migrations.ts); the production registry never includes it. It backfills `companies.nameKey` where
 * missing, which C4 asks every company writer to set: idempotent, because a row with a key is left alone.
 */
export const SMOKE_MIGRATION: Migration = {
  id: "9999-12-31-99-ci-smoke-company-name-keys",
  description: "TEST ONLY: set the missing name key of each company (CI run-twice smoke migration).",
  batchSize: 2,
  async batch({ db }, { cursor, batchSize, dryRun }) {
    const page = await db.query("companies").withIndex("by_creation_time").paginate({ cursor, numItems: batchSize });
    let changed = 0;
    for (const company of page.page) {
      if (company.nameKey !== undefined) continue;
      changed += 1;
      if (!dryRun) await db.patch(company._id, { nameKey: companyNameKey(company.name) });
    }
    return { cursor: page.continueCursor, done: page.isDone, changed };
  },
};

/** Fail closed: the exact opt-in value, a loopback deployment URL, and no real identity issuer. */
export function smokeMigrationEnabled(env: Env): boolean {
  return env.TRUTHBOARD_MIGRATION_SMOKE === "1" && isLoopbackUrl(env.CONVEX_CLOUD_URL) && !realIssuerConfigured(env);
}
