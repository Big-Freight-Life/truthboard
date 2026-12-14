import type { ReactNode } from 'react';
import './operator.css';

/** WS1: each operator page asks the server-side gate itself (`Workspace`), so the layout only brings the styles. */
export default function OperatorLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
