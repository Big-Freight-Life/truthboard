'use client';

import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { useMemo, type ReactNode } from 'react';

/** Test-only: the server reads the stand-in cookie and passes the token down, so the browser never fetches it. */
export function StandInConvexProvider({ token, children }: { token: string | null; children: ReactNode }) {
  const client = useMemo(() => {
    const created = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL as string);
    created.setAuth(async () => token);
    return created;
  }, [token]);
  return <ConvexProvider client={client}>{children}</ConvexProvider>;
}
