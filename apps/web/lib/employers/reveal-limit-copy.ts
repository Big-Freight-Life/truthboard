import { REVEAL_SAFETY_LIMIT } from '@truthboard/core';

/**
 * B1: the reveal safety limit's wording (spec 2b; prototype app.js `revealsIncludedLine`, `revealLimitNotice`). The
 * server decides the limit and when reveals open again (the next U.S. Central midnight); these only say it. Quiet:
 * nothing is shown before the limit is reached, and nothing offers more reveals. R3 shows the notice on the review
 * page; E1 shows the line in company settings.
 */
export const REVEALS_INCLUDED_LINE = `Reveals are included. A safety limit of ${REVEAL_SAFETY_LIMIT} a day protects candidates from mass reveals.`;

/** "12:00 AM Central time on Jan 16": when reveals open again, in Central time. */
function reopensText(at: number): string {
  const time = new Date(at).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' });
  const day = new Date(at).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' });
  return `${time} Central time on ${day}`;
}

/** The notice once the limit is reached: which limit, and when reveals open again. */
export function revealLimitNotice(kind: 'safety' | 'quota', reopensAt: number): string {
  const reached = kind === 'safety' ? 'You’ve reached today’s safety limit.' : 'You’ve reached today’s reveal limit for your company.';
  return `${reached} Reveals open again at ${reopensText(reopensAt)}.`;
}
