'use client';

import { ACCOUNT_NAME_MAX } from '@truthboard/core';
import { useAction, useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useState, type FormEvent, type ReactNode } from 'react';
import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import { PROVIDER_FLOW_NOTE, ROLE_NAME, accountErrorMessage, ownGapText, securityLogText, sessionLengthLabel } from '../../lib/recruiter/account-copy';
import { dateOf } from '../../lib/recruiter/company-copy';
import { WorkspaceTopBar } from '../workspace/top-bar';
import { RECRUITER_NAV } from './frame';

type Home = FunctionReturnType<typeof api.employer.account.home>;

/** Pending, error and success lines for one part of the page. */
function useFeedback() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); }
    catch (cause) { setError(accountErrorMessage(cause)); }
    finally { setBusy(false); }
  }
  const lines = (id: string) => <><div id={id} className="rc-error" role="alert">{error}</div><p className="rc-saved" role="status">{notice}</p></>;
  return { busy, run, lines };
}

const Row = ({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) =>
  <div className="ac-row"><div><strong>{title}</strong>{sub && <span>{sub}</span>}</div>{children && <div className="rc-row">{children}</div>}</div>;

const Badge = ({ tone, children }: { tone: 'ok' | 'warn' | ''; children: ReactNode }) => <span className={`rc-badge${tone ? ` ${tone}` : ''}`}>{children}</span>;

/**
 * AC1: Your account (prototype accounts.js `accountPage`) for an Admin, Recruiter or Hiring manager. Everything here is
 * the signed-in person's own, read and changed through convex/authz. Adding a passkey, turning two-step on and
 * connecting Google are the identity provider's own screens, which open with sign-in (F1): those buttons stay disabled.
 */
export function AccountPage() {
  const home = useQuery(api.employer.account.home, {});
  const manager = home?.teamRole === 'hiring_manager';
  const shell = (body: ReactNode) => <main className="rc-shell">
    <WorkspaceTopBar area={manager ? 'manager' : 'recruiter'} label={manager ? 'Hiring manager' : 'Recruiter'} items={manager ? [] : RECRUITER_NAV} />
    <div className="rc-content"><div className="rc-head"><div><h1>Your account</h1><p>Your sign-in, security and notifications.</p></div></div>{body}</div>
  </main>;
  if (home === undefined) return shell(<p className="rc-loading" role="status">Loading…</p>);
  return shell(<div className="rc-stack ac-page">
    {home.gaps.length > 0 && <p className="rc-callout warn" role="note">Your company’s security policy needs a change before you can use Truthboard: {home.gaps.map((g) => ownGapText(g, home.domain)).join('; ')}.</p>}
    <Profile home={home} />
    <Methods home={home} />
    <Passkeys home={home} />
    <TwoStep home={home} />
    <Sessions home={home} />
    {/* TODO(NT1): notification preferences (in-app and email per kind of update) arrive with notifications. */}
    <section className="rc-sheet" aria-labelledby="ac-notif-heading"><h2 id="ac-notif-heading">Notifications</h2><p className="rc-fine">Choosing where each kind of update reaches you arrives with notifications.</p></section>
    <SecurityLog home={home} />
  </div>);
}

function Profile({ home }: { home: Home }) {
  const save = useMutation(api.employer.account.saveName);
  const useEmail = useMutation(api.employer.account.useSignInEmail);
  const [name, setName] = useState(home.name ?? '');
  const { busy, run, lines } = useFeedback();
  const email = useFeedback();
  const submit = (e: FormEvent) => { e.preventDefault(); void run(() => save({ name }), 'Saved.'); };
  // Offered when this session's verified sign-in email isn't the work email on record.
  const otherEmail = home.signInEmail !== null && home.signInEmail.toLowerCase() !== (home.email ?? '').toLowerCase();
  const managed = home.domainManaged && home.domain !== null && (home.email ?? '').toLowerCase().endsWith(`@${home.domain}`);
  return <form className="rc-sheet" onSubmit={submit} aria-labelledby="ac-profile-heading">
    <h2 id="ac-profile-heading">Profile</h2>
    <p className="rc-fine">{home.teamRole ? ROLE_NAME[home.teamRole] : 'No role yet'} · {home.companyName ?? 'No company yet'}</p>
    <div className="rc-field"><label htmlFor="ac-name">Name</label><input id="ac-name" className="rc-input" value={name} required maxLength={ACCOUNT_NAME_MAX} autoComplete="name" onChange={(e) => setName(e.target.value)} /></div>
    <div className="rc-field"><label htmlFor="ac-email">Work email</label><input id="ac-email" className="rc-input" value={home.email ?? 'Not set'} readOnly aria-describedby="ac-email-help" />
      <small id="ac-email-help">{managed ? `Managed by your company’s verified domain, ${home.domain}. An Admin can change it.` : 'Set when you were invited.'}</small>
    </div>
    {otherEmail && <div className="rc-row">
      <button type="button" className="rc-btn" disabled={email.busy} onClick={() => void email.run(() => useEmail({}), 'Your work email is now the one you signed in with.')}>Use the email I signed in with</button>
    </div>}
    {otherEmail && email.lines('ac-email-error')}
    {lines('ac-profile-error')}
    <div className="rc-row end"><button className="rc-btn primary" type="submit" disabled={busy}>Save</button></div>
  </form>;
}

function Methods({ home }: { home: Home }) {
  const disconnect = useAction(api.employer.account.disconnectGoogle);
  const { busy, run, lines } = useFeedback();
  return <section className="rc-sheet" aria-labelledby="ac-methods-heading">
    <h2 id="ac-methods-heading">Sign-in methods</h2>
    <div className="ac-list">
      <Row title="Work email link" sub={`A one-time link sent to ${home.email ?? 'your work email'}`}><Badge tone="ok">On</Badge></Row>
      <Row title="Google" sub={home.methods.google ? `Your Google account at ${home.domain ?? 'your work domain'}` : 'Sign in with your company’s Google account'}>
        {home.methods.google
          ? <><Badge tone="ok">Connected</Badge><button type="button" className="rc-btn small" disabled={busy} onClick={() => void run(() => disconnect({}), 'Google disconnected.')}>Disconnect</button></>
          : <button type="button" className="rc-btn small" disabled title={PROVIDER_FLOW_NOTE}>Connect</button>}
      </Row>
    </div>
    {!home.methods.google && <p className="rc-fine">Connecting Google: {PROVIDER_FLOW_NOTE}</p>}
    {home.domainOnly && <p className="rc-fine">Your company allows sign-in only with an email at {home.domain}.</p>}
    {lines('ac-methods-error')}
  </section>;
}

function Passkeys({ home }: { home: Home }) {
  const remove = useAction(api.employer.account.removePasskey);
  const { busy, run, lines } = useFeedback();
  return <section className="rc-sheet" aria-labelledby="ac-passkeys-heading">
    <h2 id="ac-passkeys-heading">Passkeys</h2>
    <p className="rc-fine">Sign in with your device’s fingerprint, face or screen lock.</p>
    <div className="ac-list">{home.methods.passkeys.length === 0 ? <p className="rc-fine">No passkeys yet.</p> : home.methods.passkeys.map((key) =>
      <Row key={key.id} title={key.name} sub={`Added ${dateOf(key.addedAt)}`}>
        <button type="button" className="rc-btn quiet small" disabled={busy} aria-label={`Remove the passkey ${key.name}`} onClick={() => void run(() => remove({ passkeyId: key.id }), 'Passkey removed.')}>Remove</button>
      </Row>)}</div>
    <div className="rc-row"><button type="button" className="rc-btn" disabled aria-describedby="ac-passkey-note">Add a passkey</button><small id="ac-passkey-note" className="rc-fine">{PROVIDER_FLOW_NOTE}</small></div>
    {lines('ac-passkeys-error')}
  </section>;
}

function TwoStep({ home }: { home: Home }) {
  const turnOff = useAction(api.employer.account.turnOffTwoStep);
  const { busy, run, lines } = useFeedback();
  const on = home.methods.twoStep;
  return <section className="rc-sheet" aria-labelledby="ac-2fa-heading">
    <div className="rc-row between"><div><h2 id="ac-2fa-heading">Two-step verification</h2><p className="rc-fine">Ask for a code from an authenticator app after your sign-in link.</p></div><Badge tone={on ? 'ok' : 'warn'}>{on ? 'On' : 'Off'}</Badge></div>
    {home.twoStepRequired && !on && <p className="rc-callout warn" role="note">Your company requires it for everyone who can reveal.</p>}
    <div className="rc-row end">{on
      ? <button type="button" className="rc-btn" disabled={busy || home.twoStepRequired} onClick={() => void run(() => turnOff({}), 'Two-step verification is off.')}>Turn off</button>
      : <><small className="rc-fine">{PROVIDER_FLOW_NOTE}</small><button type="button" className="rc-btn primary" disabled>Turn on</button></>}</div>
    {on && home.twoStepRequired && <p className="rc-fine">Required by your company’s security policy.</p>}
    {lines('ac-2fa-error')}
  </section>;
}

function Sessions({ home }: { home: Home }) {
  const signOut = useMutation(api.employer.account.signOutSession);
  const signOutOthers = useMutation(api.employer.account.signOutOthers);
  const { busy, run, lines } = useFeedback();
  const others = home.sessions.filter((s) => !s.current).length;
  const endOne = (id: Id<'signInSessions'>) => void run(() => signOut({ sessionId: id }), 'Signed out of that session.');
  const endOthers = () => void run(() => signOutOthers({}), others === 1 ? 'Signed out of 1 other session.' : `Signed out of ${others} other sessions.`);
  return <section className="rc-sheet" aria-labelledby="ac-sessions-heading">
    <div className="rc-row between"><div><h2 id="ac-sessions-heading">Sessions and devices</h2><p className="rc-fine">Where you’re signed in. Sessions last {sessionLengthLabel(home.sessionHours)}.</p></div>
      <button type="button" className="rc-btn small" disabled={busy || others === 0} onClick={endOthers}>Sign out other sessions</button></div>
    <div className="ac-list">{home.sessions.map((s) => <Row key={s.id} title={s.device} sub={s.current ? 'Active now' : `Signed in ${dateOf(s.startedAt)}`}>
      {s.current ? <Badge tone="ok">This session</Badge> : <button type="button" className="rc-btn quiet small" disabled={busy} aria-label={`Sign out ${s.device}`} onClick={() => endOne(s.id)}>Sign out</button>}
    </Row>)}</div>
    {lines('ac-sessions-error')}
  </section>;
}

function SecurityLog({ home }: { home: Home }) {
  return <section className="rc-sheet" aria-labelledby="ac-log-heading"><h2 id="ac-log-heading">Recent security activity</h2>
    {home.log.length === 0 ? <p className="rc-fine">No changes yet.</p>
      : <div className="ac-list">{home.log.slice(0, 8).map((entry, i) => <Row key={`${entry.at}-${i}`} title={securityLogText(entry.kind, entry.detail)} sub={dateOf(entry.at)} />)}</div>}
  </section>;
}
