import { defineSchema } from "convex/server";
import { authzTables } from "./authz/schema";
import { candidateTables } from "./candidate/schema";
import { identityTables } from "./identity/schema";
import { composeTables } from "./schemaCompose";

// (SC1) One schema per domain folder, composed here. Protected tables are defined only in convex/authz/schema.ts (a
// test checks it). A table name defined by two domains is refused at load, so a later spread can never silently
// replace a protected table's definition. Schema freeze still waits on S6.
export default defineSchema(composeTables({ identity: identityTables, authz: authzTables, candidate: candidateTables }));
