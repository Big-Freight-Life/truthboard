import type { Id } from "../_generated/dataModel";
import type { Capability, CapabilityWith, Operation, RequestFor } from "./contract";

/**
 * (Z2) Guards for readers and writers that hold a capability. Deny-all stubs until the Z2 rules land.
 */

/** Operator operations: their payloads never carry candidate content. */
export type OperatorOperation = Extract<Operation, `operator.${string}` | "instance.settings">;
/** The caller's own rows. */
export type SelfOperation = Extract<Operation, `self.${string}`>;

/** A writer's runtime check that a capability is for `op` with exactly `fields` (e.g. `{ access: "publish" }`). */
export function requireCapability<Op extends Operation, F extends Partial<Omit<RequestFor<Op>, "op">>>(
  _capability: Capability,
  _op: Op,
  _fields: F,
): CapabilityWith<Op, F> {
  throw new Error("forbidden");
}

/** The named fields of a row for an operator payload: never candidate content. */
export function operatorFields<T extends Record<string, unknown>, K extends keyof T & string>(
  _capability: Capability<OperatorOperation>,
  _row: T,
  _fields: readonly K[],
): Pick<T, K> {
  throw new Error("forbidden");
}

/** Only the caller's own rows. */
export function onlyOwnRows<T extends { userId: Id<"users"> }>(_capability: Capability<SelfOperation>, _rows: readonly T[]): T[] {
  return [];
}

/** Only rows of the capability's company. */
export function onlyCompanyRows<T extends { companyId: Id<"companies"> }>(_capability: Capability, _rows: readonly T[]): T[] {
  return [];
}
