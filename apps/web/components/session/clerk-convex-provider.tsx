'use client';

import { useAuth } from '@clerk/nextjs';
import { ConvexReactClient } from 'convex/react';
import { ConvexProviderWithClerk } from 'convex/react-clerk';
import type { ReactNode } from 'react';

const client = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL as string);

/** Clerk supplies identity tokens only; the role is read from Convex by the server functions. */
export function ClerkConvexProvider({ children }: { children: ReactNode }) {
  return (
    <ConvexProviderWithClerk client={client} useAuth={useAuth}>
      {children}
    </ConvexProviderWithClerk>
  );
}
