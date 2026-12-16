/**
 * I1: the rules for counting an invite page visit as "opened" (spec 6c; prototype `noteInviteOpen`), kept apart from
 * the server action so they can be tested. The browser id is random, lives in an httpOnly cookie scoped to the invite
 * pages, and never reaches page scripts; the backend keeps only a hash of (link, browser id).
 */

/** The httpOnly browser-id cookie, sent only with requests to the invite pages (where the counting action runs). */
export const BROWSER_COOKIE = 'tb_browser';
const BROWSER_ID = /^[0-9a-f]{32}$/;
const INVITE_CODE = /^[0-9a-f]{24}$/;
const YEAR_SECONDS = 365 * 24 * 60 * 60;

export const validBrowserId = (value: string | null | undefined): value is string => typeof value === 'string' && BROWSER_ID.test(value);

/** The code to count, or null for a malformed one (counted as nothing). */
export const codeToCount = (code: unknown): string | null => (typeof code === 'string' && INVITE_CODE.test(code) ? code : null);

export function newBrowserId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** How the browser-id cookie is set: out of page scripts' reach, same-site only, and only for the invite pages. */
export function browserCookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: 'strict' as const, path: '/invite', maxAge: YEAR_SECONDS, secure };
}
