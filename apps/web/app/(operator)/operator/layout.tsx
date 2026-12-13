import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { StandInConvexProvider } from '../../../components/session/stand-in-convex-provider';
import { STAND_IN_COOKIE } from '../../../lib/session/stand-in-gate';
import './operator.css';

export const metadata = { title: 'Truthboard · Company review' };

export default async function OperatorLayout({ children }: { children: ReactNode }) {
  const token = (await cookies()).get(STAND_IN_COOKIE)?.value ?? null;
  if (!token) {
    return <main className="operator-page"><header className="operator-header"><a className="operator-brand" href="/">truthboard</a><span className="operator-label">Operator console</span></header><section className="operator-gate"><p className="operator-eyebrow">COMPANY OPERATIONS</p><h1>Operator session required</h1><p>Company review is available to provisioned operator accounts.</p></section></main>;
  }
  return <StandInConvexProvider token={token}>{children}</StandInConvexProvider>;
}
