import type { ReactNode } from 'react';
import '../../(recruiter)/recruiter/recruiter.css';

/** Q1: the hiring manager workspace. Each page asks the server-side gate itself (`Workspace`); it shares the recruiter styles. */
export default function ManagerLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
