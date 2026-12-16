import type { ReactNode } from 'react';
import { AccountAction, PublicShell } from '../../app/public-shell';
import { deniedHow, pageName, signedInAs, type WorkspaceArea } from '../../lib/workspace/system-copy';
import { WsIcon, type IconName } from './icon';
import { PolicyUpdate } from './policy-update';
import { StandInConvexProvider } from '../session/stand-in-convex-provider';
import type { PolicyKind } from '../../lib/policy/policy-copy';
import './workspace.css';

/**
 * WS1: the system pages (prototype system.js), rendered on the server in place of a workspace page when the gate says
 * so. Each is a plain public page with no session data or client code, except Policy update (RC1), which reads and
 * accepts the person's own policy with their session.
 */
function SystemDoc({ icon, kind, children }: { icon: IconName; kind: string; children: ReactNode }) {
  return <PublicShell><article className={`doc center sys-page sys-${kind}`}><span className="sys-ico"><WsIcon name={icon} /></span>{children}</article></PublicShell>;
}

export function AccessDeniedPage({ area, page, need, as, back }: { area: WorkspaceArea; page: string; need: string; as: string | null; back: string | null }) {
  return <SystemDoc icon="lock" kind="denied">
    <h1>You don’t have access to this page</h1>
    <p className="lead">{pageName(area, page)} needs the {need} role. {signedInAs(as)}</p>
    <p className="fine">{deniedHow(need)}</p>
    <div className="row sys-actions">{back ? <a className="btn primary" href={back}>Back to your workspace</a> : <a className="btn primary" href="/">Go to the home page</a>}<a className="btn" href="/support">Help and support</a></div>
  </SystemDoc>;
}

export function SessionExpiredPage() {
  // TODO(F1): "Sign in again" returns to this page once sign-in opens.
  return <SystemDoc icon="clock" kind="expired">
    <h1>Your session has ended</h1>
    <p className="lead">You were signed out after a while without activity. Sign in again to go back to where you were.</p>
    <div className="row sys-actions"><AccountAction className="btn primary">Sign in again</AccountAction></div>
    <p className="fine">You’ll return to this page. Nothing you saved is lost.</p>
  </SystemDoc>;
}

export function SignInPage({ area }: { area: WorkspaceArea }) {
  return <SystemDoc icon="lock" kind="signin">
    <h1>Sign in to continue</h1>
    <p className="lead">{area === 'operator' ? 'This area is only for the team that runs this Truthboard.' : 'Sign in to open your workspace.'}</p>
    <div className="row sys-actions"><AccountAction className="btn primary">Sign in</AccountAction><a className="btn" href="/support">Help and support</a></div>
  </SystemDoc>;
}

export function AccountSuspendedPage({ companyName, admin }: { companyName: string | null; admin: boolean }) {
  return <SystemDoc icon="info" kind="suspended">
    <h1>{companyName || 'Your company'}’s account is suspended</h1>
    <p className="lead">The team that runs this Truthboard has paused reading candidate evidence and reveals while they look into it.</p>
    <div className="sys-cols">
      <section><h2>Still works</h2><ul className="sys-ticks">{['Signing in, Your account and Admin', 'Company settings and records export', 'The audit log of earlier reveals and decisions'].map((t) => <li key={t}><WsIcon name="check" /><span>{t}</span></li>)}</ul></section>
      <section><h2>Paused</h2><ul className="sys-ticks">{['Reading candidate evidence', 'Reveals and updates to candidates', 'Invite links and publishing jobs'].map((t) => <li key={t}><WsIcon name="lock" /><span>{t}</span></li>)}</ul></section>
    </div>
    <div className="row sys-actions"><a className="btn primary" href="/support">Contact support</a>{admin && <a className="btn" href="/recruiter/company">Open Admin</a>}</div>
    <p className="fine">Write from Support and choose “A company or recruiter”. The team that runs this Truthboard replies by email.</p>
  </SystemDoc>;
}

export function MaintenancePage() {
  return <SystemDoc icon="clock" kind="maint">
    <h1>Down for maintenance</h1>
    <p className="lead">The team that runs this Truthboard is making planned updates. Your work and settings are safe. Please try again shortly.</p>
    <div className="row sys-actions"><a className="btn primary" href="/status">Check system status</a></div>
  </SystemDoc>;
}

export function UnavailablePage() {
  return <SystemDoc icon="info" kind="unavailable">
    <h1>This page isn’t available right now</h1>
    <p className="lead">We couldn’t open your workspace. Please try again shortly.</p>
    <div className="row sys-actions"><a className="btn primary" href="/status">Check system status</a><a className="btn" href="/">Go to the home page</a></div>
  </SystemDoc>;
}

export function CheckEmailPage() {
  // TODO(F1, NT1): the link is sent, and resent with a limit, once sign-in and the notification outbox exist.
  return <SystemDoc icon="file" kind="email">
    <h1>Check your email</h1>
    <p className="lead">We sent a link to <strong>your email address</strong>. Open it to confirm the address.</p>
    <p className="fine">The link works for 24 hours. Check your spam folder if it hasn’t arrived.</p>
    <div className="row sys-actions"><a className="btn" href="/support">Help and support</a></div>
  </SystemDoc>;
}


/** RC1: the current version of the person's policy, to accept before continuing. Their own session reads and accepts it. */
export function PolicyUpdatePage({ kind, token }: { kind: PolicyKind; token: string | null }) {
  return <SystemDoc icon="file" kind="policy"><StandInConvexProvider token={token}><PolicyUpdate kind={kind} /></StandInConvexProvider></SystemDoc>;
}

/** (AC1) The company's security policy isn't met: Your account stays open to fix it. */
export function PolicyNotMetPage() {
  return <SystemDoc icon="lock" kind="policy">
    <h1>Your company’s security policy needs a change</h1>
    <p className="lead">An Admin at your company turned on a security policy that your account doesn’t meet yet. Open Your account to see what to change.</p>
    <div className="row sys-actions"><a className="btn primary" href="/recruiter/account">Open Your account</a><a className="btn" href="/support">Help and support</a></div>
  </SystemDoc>;
}

/** (AC1) The company account is closed: its records are read-locked. */
export function CompanyClosedPage() {
  return <SystemDoc icon="info" kind="closed">
    <h1>This company account is closed</h1>
    <p className="lead">An Admin closed it. Its jobs are closed and its hiring records are kept, locked, for as long as the retention policy says.</p>
    <div className="row sys-actions"><a className="btn" href="/recruiter/account">Your account</a><a className="btn" href="/support">Help and support</a></div>
  </SystemDoc>;
}
