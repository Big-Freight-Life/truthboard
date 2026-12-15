/**
 * The reveal safety limit (spec 2b, 6.5; build plan B1; prototype app.js `REVEAL_SAFETY_LIMIT`).
 *
 * A quiet abuse control: at most 100 reveals per company per day, the same for every company, never sold or raised.
 * The 101st reveal of a day is refused with a notice saying when reveals open again; there is no way to buy more.
 * Until spec 13a item 2 is decided, an operator-set quota below it also applies: the effective limit is the lowest.
 *
 * The day is a U.S. Central calendar day (America/Chicago, the default company time zone), midnight to midnight.
 * Computed here from the U.S. daylight-saving rules (second Sunday in March to first Sunday in November, at 2 AM
 * local), so the backend needs no time-zone database. A day is 23 or 25 hours on the change days.
 */

export const REVEAL_SAFETY_LIMIT = 100;

/** Which limit a refusal hit: the safety limit, or a lower operator quota. */
export type RevealLimitKind = "safety" | "quota";

export type RevealAllowance =
  | { allowed: true; limit: number; used: number }
  | { allowed: false; limit: number; kind: RevealLimitKind; reopensAt: number };

/** The Central calendar day an instant falls in, as YYYY-MM-DD. */
export function centralDay(_at: number): string {
  throw new Error("B1 contract stub");
}

/** The instant reveals open again after a refusal at `at`: the next Central midnight. */
export function nextCentralMidnight(_at: number): number {
  throw new Error("B1 contract stub");
}

/** The limit in force: the safety limit, or a lower whole operator quota. */
export function effectiveRevealLimit(_quota: number | null): { limit: number; kind: RevealLimitKind } {
  return { limit: 0, kind: "safety" };
}

/** Whether one more reveal fits today, given how many the company already made today. Deny-all until B1 lands. */
export function revealAllowance(_used: number, _quota: number | null, at: number): RevealAllowance {
  return { allowed: false, limit: 0, kind: "safety", reopensAt: at };
}
