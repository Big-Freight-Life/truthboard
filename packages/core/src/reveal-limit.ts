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

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const CST = -6 * HOUR;
const CDT = -5 * HOUR;

/** The day of the month of the nth Sunday (1-based) of a month (0-based), in a year. */
function nthSunday(year: number, month: number, n: number): number {
  const firstWeekday = new Date(Date.UTC(year, month, 1)).getUTCDay();
  return 1 + ((7 - firstWeekday) % 7) + 7 * (n - 1);
}

/** Central's offset from UTC at an instant: daylight time from 2 AM CST on the second Sunday in March to 2 AM CDT on the first Sunday in November. */
function centralOffset(at: number): number {
  const year = new Date(at).getUTCFullYear();
  const starts = Date.UTC(year, 2, nthSunday(year, 2, 2), 2) - CST;
  const ends = Date.UTC(year, 10, nthSunday(year, 10, 1), 2) - CDT;
  return at >= starts && at < ends ? CDT : CST;
}

/** The Central calendar day an instant falls in, as YYYY-MM-DD. */
export function centralDay(at: number): string {
  return new Date(at + centralOffset(at)).toISOString().slice(0, 10);
}

/** The instant reveals open again after a refusal at `at`: the next Central midnight. */
export function nextCentralMidnight(at: number): number {
  const local = new Date(at + centralOffset(at));
  const nextLocalMidnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + DAY;
  // Midnight is never inside a change hour (they happen at 2 AM), so the offset just before it is the one at it.
  return nextLocalMidnight - centralOffset(nextLocalMidnight - HOUR * 3);
}

/** The limit in force: the safety limit, or a lower whole operator quota. A quota that isn't a whole count allows none. */
export function effectiveRevealLimit(quota: number | null): { limit: number; kind: RevealLimitKind } {
  if (quota === null) return { limit: REVEAL_SAFETY_LIMIT, kind: "safety" };
  if (!Number.isSafeInteger(quota) || quota < 0) return { limit: 0, kind: "quota" };
  return quota < REVEAL_SAFETY_LIMIT ? { limit: quota, kind: "quota" } : { limit: REVEAL_SAFETY_LIMIT, kind: "safety" };
}

/** Whether one more reveal fits today, given how many the company already made today. An unreadable count refuses. */
export function revealAllowance(used: number, quota: number | null, at: number): RevealAllowance {
  const { limit, kind } = effectiveRevealLimit(quota);
  if (Number.isSafeInteger(used) && used >= 0 && used < limit) return { allowed: true, limit, used: used + 1 };
  return { allowed: false, limit, kind, reopensAt: nextCentralMidnight(at) };
}

/**
 * (JOB1 retention) How many past Central days of reveal counts are kept: a day's row is deleted once it is more than
 * this many days before today. Only today's row is ever read, so deleting older ones never changes a limit decision.
 */
export const REVEAL_USAGE_KEEP_DAYS = 30;

const DAY_STRING = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The calendar day `n` whole days before `day` (YYYY-MM-DD). A malformed day gives "", which sorts before every day. */
export function daysBefore(day: string, n: number): string {
  const m = DAY_STRING.exec(day);
  if (!m || !Number.isSafeInteger(n) || n < 0) return "";
  const start = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // A day that doesn't exist (Feb 30) rolls over in Date.UTC: refuse it rather than count from the wrong day.
  if (new Date(start).toISOString().slice(0, 10) !== day) return "";
  return new Date(start - n * DAY).toISOString().slice(0, 10);
}

/** The oldest Central day whose reveal count is kept at `at`: rows for days before it may be deleted. */
export function revealUsageCutoff(at: number): string {
  return daysBefore(centralDay(at), REVEAL_USAGE_KEEP_DAYS);
}
