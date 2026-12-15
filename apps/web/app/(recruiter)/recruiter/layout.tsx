import type { ReactNode } from 'react';
import './recruiter.css';

/** WS1: each recruiter page asks the server-side gate itself (`Workspace`), so the layout only brings the styles. */
export default function RecruiterLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
