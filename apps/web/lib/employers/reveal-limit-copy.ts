/**
 * B1: the reveal safety limit's wording (spec 2b; prototype app.js `revealsIncludedLine`, `revealLimitNotice`). The
 * server decides the limit and when reveals open again; these only say it. Quiet: nothing is shown before the limit is
 * reached, and nothing offers more reveals.
 */
export const REVEALS_INCLUDED_LINE = '';

/** The notice once the limit is reached. Contract stub. */
export function revealLimitNotice(_kind: 'safety' | 'quota', _reopensAt: number): string {
  return '';
}
