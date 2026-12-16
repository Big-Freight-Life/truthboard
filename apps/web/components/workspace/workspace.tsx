import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { readWorkspaceGate } from '../../lib/workspace/gate-server';
import { SYSTEM_TITLE, type SystemPageKind, type WorkspaceArea } from '../../lib/workspace/system-copy';
import { StandInConvexProvider } from '../session/stand-in-convex-provider';
import { GpcRecorder } from './gpc-recorder';
import { WorkspaceAccountProvider } from './workspace-account';
import { AccessDeniedPage, AccountSuspendedPage, CompanyClosedPage, MaintenancePage, PolicyNotMetPage, PolicyUpdatePage, SessionExpiredPage, SignInPage, UnavailablePage } from './system-pages';

/** The system page the gate chose, or `null` when the page opens. */
async function systemKind(area: WorkspaceArea, page: string): Promise<SystemPageKind | null> {
  const { view } = await readWorkspaceGate(area, page);
  if (!view) return 'unavailable';
  return view.decision.kind === 'open' ? null : view.decision.kind;
}

/** The tab title: the page's own, or the system page's that replaces it. */
export async function workspaceMetadata(area: WorkspaceArea, page: string, title: string): Promise<Metadata> {
  const kind = await systemKind(area, page);
  return { title: `Truthboard · ${kind ? SYSTEM_TITLE[kind] : title}` };
}

/**
 * WS1: every workspace page renders inside this. It asks the server-side gate first (`readWorkspaceGate`) and renders
 * the system page it names instead of the page: Access denied comes from the server, never from a hidden link, and a
 * denied page's code and data never reach the browser. When the page opens, its client code gets the session.
 */
export async function Workspace({ area, page, children }: { area: WorkspaceArea; page: string; children: ReactNode }) {
  const { token, view } = await readWorkspaceGate(area, page);
  if (!view) return <UnavailablePage />;
  const { decision } = view;
  switch (decision.kind) {
    case 'open':
      return <StandInConvexProvider token={token}><GpcRecorder /><WorkspaceAccountProvider area={area} account={view.account}>{children}</WorkspaceAccountProvider></StandInConvexProvider>;
    case 'maintenance': return <MaintenancePage />;
    case 'session-expired':
    // AC1: the web server records a new session before this point; one it couldn't record reads as ended.
    case 'session-unregistered': return <SessionExpiredPage />;
    case 'policy-not-met': return <PolicyNotMetPage />;
    case 'company-closed': return <CompanyClosedPage />;
    case 'sign-in': return <SignInPage area={area} />;
    case 'account-suspended': return <AccountSuspendedPage companyName={view.companyName} admin={view.account?.as === 'admin'} />;
    case 'access-denied': return <AccessDeniedPage area={area} page={page} need={decision.need} as={decision.as} back={decision.back} />;
    case 'policy-update': return <PolicyUpdatePage kind={decision.policy} token={token} />;
  }
}
