import 'server-only';
import { ConvexHttpClient } from 'convex/browser';
import type { FunctionReturnType } from 'convex/server';
import { deviceLabel } from '@truthboard/core';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { api } from '../../../../convex/_generated/api';
import { STAND_IN_COOKIE } from '../session/stand-in-gate';
import type { WorkspaceArea } from './system-copy';

export type WorkspaceView = FunctionReturnType<typeof api.workspace.shell.gate>;
export type GateResult = { token: string | null; view: WorkspaceView | null };

const ask = (token: string | null, area: WorkspaceArea, page: string) => {
  const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL as string);
  if (token) client.setAuth(token);
  return client.query(api.workspace.shell.gate, { area, page });
};

/**
 * WS1: asks the app's own backend, on the server, which page to show before a workspace page renders. The session
 * token is read from the cookie here and never reaches the browser unless the page opens, or (RC1) the page is
 * Policy update, which accepts the person's own policy with it. A token the backend no
 * longer accepts (expired, revoked) is an ended session; maintenance still wins over it. Cached per request, so the
 * page and its title share one read. `view: null` means the backend couldn't be asked: the page shows Not available.
 */
export const readWorkspaceGate = cache(async (area: WorkspaceArea, page: string): Promise<GateResult> => {
  const token = (await cookies()).get(STAND_IN_COOKIE)?.value ?? null;
  if (!process.env.NEXT_PUBLIC_CONVEX_URL) return { token, view: null };
  try {
    const view = await ask(token, area, page);
    // (AC1) A signed-in employer session Truthboard hasn't recorded yet: record it (with a device label from the
    // browser's user agent, nothing else), then ask again. The backend decides everything; this only starts it.
    if (token && view.decision.kind === 'session-unregistered') {
      const client = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL as string);
      client.setAuth(token);
      await client.mutation(api.identity.session.begin, { device: deviceLabel((await headers()).get('user-agent')) });
      return { token, view: await ask(token, area, page) };
    }
    return { token, view };
  } catch {
    if (!token) return { token, view: null };
  }
  // The backend refused the token: ask again as a visitor, so maintenance still shows first.
  try {
    const anonymous = await ask(null, area, page);
    if (anonymous.decision.kind === 'maintenance') return { token, view: anonymous };
    return { token, view: { decision: { kind: 'session-expired' }, account: null, companyName: null } };
  } catch {
    return { token, view: null };
  }
});
