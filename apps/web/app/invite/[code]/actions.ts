'use server';

import { ConvexHttpClient } from 'convex/browser';
import { cookies, headers } from 'next/headers';
import { api } from '../../../../../convex/_generated/api';
import { BROWSER_COOKIE, browserCookieOptions, codeToCount, newBrowserId, validBrowserId } from '../../../lib/invite/open-count';
import { STAND_IN_COOKIE } from '../../../lib/session/stand-in-gate';

/**
 * I1: counts an invite page visit as "opened", once per link per browser (spec 6c). A server action, so Next checks
 * that it comes from this site; the browser id stays in an httpOnly cookie set here, and the backend keeps only a hash
 * of it. The visitor's session goes with the call, so a member of the job's company previewing the page isn't counted.
 * Only this action can count: it passes the server-only `INVITE_OPEN_SECRET`, which the backend checks, and without it
 * nothing is sent (fail closed). Best effort, and it returns nothing, so the page can't learn whether anything counted.
 * TODO(F1): the owner sets INVITE_OPEN_SECRET (a fresh random value, 32+ characters) in both Vercel and Convex.
 */
export async function noteInviteOpen(rawCode: string): Promise<void> {
  const code = codeToCount(rawCode);
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  const secret = process.env.INVITE_OPEN_SECRET;
  if (!code || !url || !secret) return;
  const jar = await cookies();
  let browser = jar.get(BROWSER_COOKIE)?.value;
  if (!validBrowserId(browser)) {
    browser = newBrowserId();
    const proto = (await headers()).get('x-forwarded-proto');
    jar.set(BROWSER_COOKIE, browser, browserCookieOptions(proto === 'https' || process.env.NODE_ENV === 'production'));
  }
  // TODO(F1): pass the Clerk session token too once sign-in opens; today only the stand-in session exists.
  const token = jar.get(STAND_IN_COOKIE)?.value ?? null;
  const client = new ConvexHttpClient(url);
  if (token) client.setAuth(token);
  await client.mutation(api.invite.page.countOpen, { code, browser, secret }).catch(() => undefined);
}
