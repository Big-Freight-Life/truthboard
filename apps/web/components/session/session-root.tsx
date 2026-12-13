import { ClerkProvider } from '@clerk/nextjs';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { chooseSessionKind } from '../../lib/session/choose';
import { STAND_IN_COOKIE } from '../../lib/session/stand-in-gate';
import { ClerkConvexProvider } from './clerk-convex-provider';
import { StandInConvexProvider } from './stand-in-convex-provider';

/**
 * Wraps authenticated areas only (the public pages stay provider-free and need no keys).
 * Social sign-in providers are not configured here; see lib/config/flags.ts.
 */
export async function SessionRoot({ children }: { children: ReactNode }) {
  const kind = chooseSessionKind(process.env);
  if (kind === 'clerk') {
    return (
      <ClerkProvider>
        <ClerkConvexProvider>{children}</ClerkConvexProvider>
      </ClerkProvider>
    );
  }
  if (kind === 'stand-in') {
    const token = (await cookies()).get(STAND_IN_COOKIE)?.value ?? null;
    return <StandInConvexProvider token={token}>{children}</StandInConvexProvider>;
  }
  return <>{children}</>;
}
