import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { StandInConvexProvider } from '../../../components/session/stand-in-convex-provider';
import { STAND_IN_COOKIE } from '../../../lib/session/stand-in-gate';
import './recruiter.css';

export const metadata = { title: 'Truthboard · Admin & team' };

export default async function RecruiterLayout({ children }: { children: ReactNode }) {
  const token = (await cookies()).get(STAND_IN_COOKIE)?.value ?? null;
  if (!token) return <main className="rc-shell"><header className="rc-top"><a className="rc-brand" href="/">truthboard</a><span className="rc-label">Recruiter workspace</span></header><section className="rc-gate"><p className="rc-eyebrow">RECRUITER WORKSPACE</p><h1>Recruiter session required</h1><p>Sign in with a recruiter account to manage your company.</p></section></main>;
  return <StandInConvexProvider token={token}>{children}</StandInConvexProvider>;
}
