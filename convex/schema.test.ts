import { describe, expect, it } from "vitest";
import { CANDIDATE_OWNED, IDENTITY_OWNED, PROTECTED } from "../scripts/import-boundary.mjs";
import { authzTables } from "./authz/schema";
import { candidateTables } from "./candidate/schema";
import { identityTables } from "./identity/schema";
import schema from "./schema";
import { composeTables } from "./schemaCompose";

// (SC1) One schema per domain folder. The protected tables' definitions are security-critical: they live only in
// convex/authz/schema.ts, and every table defined there is protected by the import boundary.
const domains = { identity: identityTables, authz: authzTables, candidate: candidateTables } as const;

describe("schema composition", () => {
  it("is exactly the domains' tables, each defined once", () => {
    const all = Object.values(domains).flatMap((tables) => Object.keys(tables));
    expect(new Set(all).size).toBe(all.length);
    expect(Object.keys(schema.tables).sort()).toEqual([...all].sort());
  });

  it("refuses a table two domains define, whichever comes first", () => {
    expect(() => composeTables({ authz: { companies: 1 }, candidate: { companies: 2 } })).toThrow('table "companies" is defined by both authz and candidate');
    expect(() => composeTables({ candidate: { companies: 2 }, authz: { companies: 1 } })).toThrow('table "companies" is defined by both candidate and authz');
    expect(composeTables({ a: { x: 1 }, b: { y: 2 } })).toEqual({ x: 1, y: 2 });
  });

  it("defines every protected table in convex/authz, and only protected tables there", () => {
    for (const name of Object.keys(authzTables)) expect(PROTECTED.has(name), name).toBe(true);
    for (const [domain, tables] of Object.entries(domains)) {
      if (domain === "authz") continue;
      for (const name of Object.keys(tables)) expect(PROTECTED.has(name), `${domain} defines protected table ${name}`).toBe(false);
    }
  });

  it("defines candidate-owned tables in convex/candidate and identity-owned tables in convex/identity", () => {
    for (const name of CANDIDATE_OWNED) expect(Object.keys(candidateTables), name).toContain(name);
    for (const name of IDENTITY_OWNED) expect(Object.keys(identityTables), name).toContain(name);
  });
});
