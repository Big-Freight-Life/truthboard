/**
 * Versions and generations are compared by equality all over the system (receipt versions,
 * job versions, artifact versions, request and deletion generations). Above 2**53 distinct
 * integers collapse to the same number, so every one of them must be a safe integer.
 */
export function isVersion(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 1;
}

export function isGeneration(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
}

export function assertVersion(n: unknown, label: string): asserts n is number {
  if (!isVersion(n)) throw new Error(`invalid ${label}`);
}

/** Checked increment: refuses to reuse a version when the safe-integer range is exhausted. */
export function nextVersion(n: number, label: string): number {
  assertVersion(n, label);
  const next = n + 1;
  if (!Number.isSafeInteger(next)) throw new Error(`${label} exhausted`);
  return next;
}
