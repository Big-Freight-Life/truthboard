import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { FORBIDDEN, OPERATOR_FIELDS, OPERATOR_NEVER, type Capability, type CapabilityWith, type Operation, type OperatorOperation, type RequestFor, type SelfOperation } from "./contract";

/**
 * (Z2) Guards for the readers and writers that hold a capability. Each one refuses with the opaque `forbidden` error,
 * like a denial. They narrow what a capability already allows; none of them can widen it.
 */
const refuse = (): never => {
  throw new ConvexError(FORBIDDEN);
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
  if (capability.op !== op) return refuse();
  const held = capability as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(fields)) if (!own(held, key) || held[key] !== value) return refuse();
  return capability as unknown as CapabilityWith<Op, F>;
}

/**
 * The named fields of one row for an operator payload. Every field must be on the operation's allow-list
 * (`OPERATOR_FIELDS`), never a name in `OPERATOR_NEVER`, and hold a plain value (string, number, boolean, null or
 * undefined), so candidate content cannot ride inside an allowed field. Refuses any capability that is not an
 * operator's, for a rev 9 operator operation.
 */
export function operatorFields<T extends Record<string, unknown>, K extends keyof T & string>(
  capability: Capability<OperatorOperation>,
  row: T,
  fields: readonly K[],
): Pick<T, K> {
  const op: string = capability.op;
  if (!own(OPERATOR_FIELDS, op) || capability.actor?.role !== "operator") return refuse();
  const allowed = OPERATOR_FIELDS[op as OperatorOperation];
  const never: readonly string[] = OPERATOR_NEVER;
  const picked: Record<string, unknown> = {};
  for (const field of fields) {
    if (!allowed.includes(field) || never.includes(field)) return refuse();
    const value = own(row, field) ? row[field] : undefined;
    if (value !== null && value !== undefined && typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return refuse();
    picked[field] = value;
  }
  return picked as Pick<T, K>;
}

/** Only the caller's own rows, for a `self.*` capability (whose user id came from the session). */
export function onlyOwnRows<T extends { userId: Id<"users"> }>(capability: Capability<SelfOperation>, rows: readonly T[]): T[] {
  const op: string = capability.op;
  const userId = capability.userId;
  if (!op.startsWith("self.") || !userId || userId !== capability.actor.userId) return refuse();
  return rows.filter((row) => row.userId === userId);
}

/** Only rows of the capability's company (derived by `authorize` from the job or the caller's membership). */
export function onlyCompanyRows<T extends { companyId: Id<"companies"> }>(capability: Capability, rows: readonly T[]): T[] {
  const companyId = capability.companyId;
  if (!companyId) return refuse();
  return rows.filter((row) => row.companyId === companyId);
}
