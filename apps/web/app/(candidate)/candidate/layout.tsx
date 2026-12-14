import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { CandidateAccountGate } from '../../../components/candidate/candidate-frame';
import { StandInConvexProvider } from '../../../components/session/stand-in-convex-provider';
import { STAND_IN_COOKIE } from '../../../lib/session/stand-in-gate';
import './candidate.css';

export const metadata = { title: 'Truthboard · My evidence' };

export default async function CandidateLayout({ children }: { children: ReactNode }) {
  const token = (await cookies()).get(STAND_IN_COOKIE)?.value ?? null;
  if (!token) return <main className="candidate-shell"><header className="candidate-top"><a className="candidate-brand" href="/">truthboard</a><span>My evidence</span></header><section className="candidate-gate"><p className="candidate-eyebrow">CANDIDATE WORKSPACE</p><h1>Candidate session required</h1><p>Sign in with a candidate account to manage your evidence.</p></section></main>;
  return <StandInConvexProvider token={token}><CandidateAccountGate>{children}</CandidateAccountGate></StandInConvexProvider>;
}
