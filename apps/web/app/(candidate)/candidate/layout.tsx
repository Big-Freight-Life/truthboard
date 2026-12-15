import type { ReactNode } from 'react';
import './candidate.css';

/** WS1: each candidate page asks the server-side gate itself (`CandidateGate`), so the layout only brings the styles. */
export default function CandidateLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
