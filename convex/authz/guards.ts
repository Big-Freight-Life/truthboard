import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { CONFIG_TEXT_MAX } from "@truthboard/core";
import {
  CONFIG_TEXT_OPERATIONS,
  FORBIDDEN,
  OPERATOR_ENUMS,
  OPERATOR_FIELD_KINDS,
  OPERATOR_FIELDS,
  OPERATOR_NEVER,
  TEXT_FIELD_MAX,
  type Actor,
  type Capability,
  type CapabilityWith,
  type Operation,
  type OperatorField,
  type OperatorOperation,
  type OperatorPayload,
  type OperatorResult,
  type RequestFor,
  type SelfOperation,
} from "./contract";
import { authorize } from "./index";

/**
 * (Z2) Guards for the readers and writers that hold a capability. Each refuses with the opaque `forbidden` error, like
 * a denial; the `rule` it carries is for tests and the audit log, and never reaches a client (only the error's data
 * does). They narrow what a capability already allows; none of them can widen it.
 */
export type RefusalRule =
  | "wrong_operation"
  | "field_mismatch"
  | "no_actor"
  | "not_operator"
  | "never"
  | "not_listed"
  | "wrong_kind"
  | "text_not_allowed"
  | "not_enum_value"
  | "not_self"
  | "not_own_user"
  | "no_company"
  | "not_operator_payload";

export class Refusal extends ConvexError<typeof FORBIDDEN> {
  constructor(readonly rule: RefusalRule) {
    super(FORBIDDEN);
  }
}
const refuse = (rule: RefusalRule): never => {
  throw new Refusal(rule);
};
const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);

/**
 * A writer's runtime check that a capability is for `op` with exactly these field values, e.g.
 * `requireCapability(capability, "employer.jobs", { access: "publish" })`. The types already refuse a draft capability
 * where a publish one is needed; this refuses it when a capability reaches the writer some other way.
 */
export function requireCapability<Op extends Operation, F extends Partial<Omit<RequestFor<Op>, "op">>>(
  capability: Capability,
  op: Op,
  fields: F,
): CapabilityWith<Op, F> {
  if (capability.op !== op) return refuse("wrong_operation");
  const held = capability as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(fields)) if (!own(held, key) || held[key] !== value) return refuse("field_mismatch");
  return capability as unknown as CapabilityWith<Op, F>;
}

/**
 * Every writer calls this: it refuses a capability with no actor (a `public.*` one, read-only by definition) and
 * returns the verified caller.
 */
export function requireActor(capability: Capability): Actor {
  const actor = capability.actor;
  if (!actor) return refuse("no_actor");
  return actor;
}

/** The tables `operatorFields` checks against. Passed in only so a test can prove each rule holds on its own. */
export type OperatorTables = {
  fields: Readonly<Record<string, readonly string[]>>;
  kinds: Readonly<Record<string, string>>;
  enums: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
  never: readonly string[];
};
const CONTRACT_TABLES: OperatorTables = { fields: OPERATOR_FIELDS, kinds: OPERATOR_FIELD_KINDS, enums: OPERATOR_ENUMS, never: OPERATOR_NEVER };
// A database id's shape: 16 to 40 letters and digits. It refuses any text with a space or punctuation (so no sentence),
// not every name-like token: a backstop behind the allow-lists, not proof the value is an id.
const DATABASE_ID = /^[0-9A-Za-z]{16,40}$/;
// Every payload `operatorFields` made, frozen. `operatorRead` returns only these: the type brand alone can be faked
// with a cast, and a spread copies it onto a new object that carries anything.
const MADE_BY_OPERATOR_FIELDS = new WeakSet<object>();

/**
 * `operatorFields` against the given tables, for the guard's own tests. Its result is frozen but never registered, so
 * `operatorRead` refuses it: only `operatorFields`, with the contract's tables, makes a payload a reader may return.
 * The import boundary refuses this name outside the guards.
 */
export function pickOperatorFields<T extends Record<string, unknown>, K extends keyof T & string>(
  tables: OperatorTables,
  capability: Capability<OperatorOperation>,
  row: T,
  fields: readonly K[],
): OperatorPayload<Pick<T, K>> {
  const op: string = capability.op;
  if (!own(tables.fields, op) || capability.actor?.role !== "operator") return refuse("not_operator");
  const listed = tables.fields[op]!;
  const enums = own(tables.enums, op) ? tables.enums[op]! : {};
  const picked: Record<string, unknown> = {};
  for (const field of fields) {
    if (tables.never.includes(field)) return refuse("never");
    if (!listed.includes(field)) return refuse("not_listed");
    const value = own(row, field) ? row[field] : undefined;
    if (value !== null && value !== undefined) {
      const kind = own(tables.kinds, field) ? tables.kinds[field] : undefined;
      if (kind === "number") {
        if (typeof value !== "number" || !Number.isFinite(value)) return refuse("wrong_kind");
      } else if (kind === "boolean") {
        if (typeof value !== "boolean") return refuse("wrong_kind");
      } else if (kind === "id") {
        if (typeof value !== "string" || !DATABASE_ID.test(value)) return refuse("wrong_kind");
      } else if (kind === "text") {
        // (JM1) Operator-written settings text, for the listed operations only: a short string with no control character.
        if (!CONFIG_TEXT_OPERATIONS.includes(op as OperatorOperation)) return refuse("text_not_allowed");
        // (AG1) A field may have its own limit (`TEXT_FIELD_MAX`); any other text field holds at most CONFIG_TEXT_MAX.
        const max = own(TEXT_FIELD_MAX, field) ? TEXT_FIELD_MAX[field as OperatorField]! : CONFIG_TEXT_MAX;
        if (typeof value !== "string" || value.length > max || /\p{Cc}/u.test(value)) return refuse("wrong_kind");
      } else if (kind === "enum") {
        if (typeof value !== "string") return refuse("wrong_kind");
        const allowed = own(enums, field) ? enums[field]! : [];
        if (!allowed.includes(value)) return refuse("not_enum_value");
      } else {
        return refuse("wrong_kind");
      }
    }
    picked[field] = value;
  }
  return Object.freeze(picked) as OperatorPayload<Pick<T, K>>;
}

/**
 * The named fields of one row for an operator payload, the only way to make an `OperatorPayload`. Each field must be
 * on the operation's allow-list (`OPERATOR_FIELDS`) and never a name in `OPERATOR_NEVER`, and its value must be of its
 * kind (`OPERATOR_FIELD_KINDS`): a finite number, a boolean, a database id, or a value on the operation's list for an enum field
 * (`OPERATOR_ENUMS`). No other string and no object or array passes, so free text cannot ride in an allowed field. The
 * one exception (JM1) is a `text` field, for the operations in `CONFIG_TEXT_OPERATIONS` only: operator-written
 * settings (a short string with no control character), never candidate data.
 * Refuses any capability that is not an operator's, for a rev 9 operator operation.
 */
export function operatorFields<T extends Record<string, unknown>, K extends keyof T & string>(
  capability: Capability<OperatorOperation>,
  row: T,
  fields: readonly K[],
): OperatorPayload<Pick<T, K>> {
  const payload = pickOperatorFields(CONTRACT_TABLES, capability, row, fields);
  MADE_BY_OPERATOR_FIELDS.add(payload);
  return payload;
}

/**
 * A reader's result is `null`, or payloads `operatorFields` made, one or a list: anything else is refused. A list is
 * copied once into a frozen snapshot, which is checked and returned, so a Proxy or getter cannot swap an item after the
 * check.
 */
function checkOperatorResult<T>(result: OperatorResult<T>): OperatorResult<T> {
  if (result === null) return null;
  const made = (item: unknown) => typeof item === "object" && item !== null && MADE_BY_OPERATOR_FIELDS.has(item);
  if (Array.isArray(result)) {
    const list: readonly unknown[] = Object.freeze([...(result as readonly unknown[])]);
    for (const item of list) if (!made(item)) return refuse("not_operator_payload");
    return list as OperatorResult<T>;
  }
  if (!made(result)) return refuse("not_operator_payload");
  return result;
}

/**
 * Every rev 9 operator reader and writer: authorizes the request in the same transaction and runs `read` with the
 * capability. `read` must return operator payloads (or `null`): a row read from a table does not type-check, and at
 * runtime every returned payload (each item of a list) must be one `operatorFields` made, so a cast or a spread is
 * refused. The import boundary refuses a rev 9 operator operation named anywhere but here.
 */
export async function operatorRead<R extends RequestFor<OperatorOperation>, T>(
  ctx: QueryCtx,
  request: R,
  read: (capability: Capability<R["op"], R>) => Promise<OperatorResult<T>>,
): Promise<OperatorResult<T>> {
  const decision = await authorize(ctx, request);
  if (!decision.allowed) throw new ConvexError(FORBIDDEN);
  return checkOperatorResult(await read(decision.capability));
}

/** Only the caller's own rows, for a `self.*` capability (whose user id came from the session). */
export function onlyOwnRows<T extends { userId: Id<"users"> }>(capability: Capability<SelfOperation>, rows: readonly T[]): T[] {
  const op: string = capability.op;
  if (!op.startsWith("self.")) return refuse("not_self");
  const userId = capability.userId;
  if (!userId || userId !== capability.actor.userId) return refuse("not_own_user");
  return rows.filter((row) => row.userId === userId);
}

/** Only rows of the capability's company (derived by `authorize` from the job or the caller's membership). */
export function onlyCompanyRows<T extends { companyId: Id<"companies"> }>(capability: Capability, rows: readonly T[]): T[] {
  const companyId = capability.companyId;
  if (!companyId) return refuse("no_company");
  return rows.filter((row) => row.companyId === companyId);
}
