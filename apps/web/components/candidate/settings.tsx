'use client';

import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import { useConvex, useMutation, useQuery } from 'convex/react';
import { useEffect, useState } from 'react';
import { ACCESS_KIND_COPY as ACCESS_LABEL, ALWAYS_SENT, NOTIFICATION_COPY, NOTIFICATION_ORDER, REQUEST_COPY, SETTINGS_TABS, type SettingsTab } from '../../lib/candidate/account-copy';
import { candidateErrorMessage } from '../../lib/candidate/errors';
import { GPC_LINE, acceptedLine } from '../../lib/policy/policy-copy';
import { CandidatePage, type AccountStatus } from './candidate-frame';
import { ConsentSwitches } from './onboarding';

type Points = { age: boolean; score: boolean; reveal: boolean; human: boolean };
type Channels = { app: boolean; email: boolean };
type Prefs = Record<(typeof NOTIFICATION_ORDER)[number], Channels>;
type Blocks = { companies: { companyId: string; name: string | null }[]; names: { name: string; nameKey: string }[] };
type AccessEntry = { id: string; at: number; kind: string; companyId: string | null; companyName: string | null; blocked: boolean; blockedBy: 'company' | 'name' | null; blockedNameKey: string | null };
type Request = { id: string; type: 'review' | 'correct'; detail: string; status: string; createdAt: number };
type Receipt = { _id: string; claim: string; state: string };

const dateOf = (at: number) => new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** Pending, error and success lines for one form. */
function useFeedback() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  /** Runs a server action. A string it resolves to is shown as the problem; anything else counts as success. */
  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(''); setNotice('');
    try { const result = await action(); if (typeof result === 'string') setError(result); else setNotice(success); }
    catch (cause) { setError(candidateErrorMessage(cause)); }
    finally { setBusy(false); }
  }
  const lines = (id: string) => <><div id={id} className="candidate-error" role="alert">{error}</div><p className="candidate-saved" role="status">{notice}</p></>;
  return { busy, run, lines };
}

/** Settings (C4), ported from the prototype's settings page: one section per tab. */
export function Settings({ tab }: { tab: SettingsTab }) {
  const status = useQuery(api.candidate.account.status, {}) as AccountStatus | undefined;
  const body = !status ? <p className="candidate-loading" role="status">Loading…</p>
    : tab === 'profile' ? <ProfileTab status={status} />
    : tab === 'sharing' ? <SharingTab status={status} />
    : tab === 'companies' ? <CompaniesTab />
    : tab === 'notifications' ? <NotificationsTab />
    : <DataTab />;
  return <CandidatePage current="settings" title="Settings" lead="Your profile, what’s shared, and your data."><div className="candidate-settings"><nav className="candidate-subnav" aria-label="Settings">{SETTINGS_TABS.map(([id, label]) => <a key={id} href={`/candidate/settings/${id}`} aria-current={tab === id ? 'page' : undefined}>{label}</a>)}</nav><section className="candidate-settings-body">{body}</section></div></CandidatePage>;
}

function ProfileTab({ status }: { status: AccountStatus }) {
  const saveProfile = useMutation(api.candidate.account.saveProfile);
  const [name, setName] = useState(status.profile?.name ?? '');
  const [bio, setBio] = useState(status.profile?.bio ?? '');
  const { busy, run, lines } = useFeedback();
  return <form className="candidate-sheet" aria-labelledby="profile-heading" onSubmit={(e) => { e.preventDefault(); void run(() => saveProfile({ name, linkedinUrl: status.profile?.linkedinUrl ?? '', bio }), 'Saved.'); }}>
    <h2 id="profile-heading">Profile</h2><p className="candidate-fine">Recruiters see this only after they reveal you.</p>
    <div className="candidate-field"><label htmlFor="set-name">Name</label><input id="set-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required /></div>
    <div className="candidate-field"><label htmlFor="set-bio">Short bio <em>(optional)</em></label><textarea id="set-bio" rows={3} maxLength={280} value={bio} onChange={(e) => setBio(e.target.value)} /></div>
    {lines('profile-error')}<div className="candidate-row end"><button className="candidate-btn primary" disabled={busy}>Save</button></div>
  </form>;
}

function SharingTab({ status }: { status: AccountStatus }) {
  const saveProfile = useMutation(api.candidate.account.saveProfile);
  const saveConsent = useMutation(api.candidate.account.saveConsent);
  const current = status.consent && status.consent.version === status.consentVersion ? status.consent.points : {};
  const [points, setPoints] = useState<Points>({ age: false, score: false, reveal: false, human: false, ...current });
  const [linkedin, setLinkedin] = useState(status.profile?.linkedinUrl ?? '');
  const { busy, run, lines } = useFeedback();
  const outdated = status.consent !== null && status.consent.version !== status.consentVersion;
  return <form className="candidate-sheet" aria-labelledby="sharing-heading" onSubmit={(e) => { e.preventDefault(); void run(async () => {
    if (status.profile && linkedin !== status.profile.linkedinUrl) await saveProfile({ name: status.profile.name, linkedinUrl: linkedin, bio: status.profile.bio });
    const saved = await saveConsent({ version: status.consentVersion, points });
    if (!saved.consentInForce) return 'Choices saved. Recruiters can’t see your profile until every point is on.';
  }, 'Choices saved. Recruiters can see your approved work.'); }}>
    <h2 id="sharing-heading">Sharing</h2><p className="candidate-fine">Choose how recruiters may use your approved work. You can change these choices at any time. <span>Consent text v{status.consentVersion}</span></p>
    {outdated && <p className="candidate-fine" role="note">The consent text changed since you accepted version {status.consent!.version}. Review each point below and save to accept the current version.</p>}
    <div className="candidate-field"><label htmlFor="set-linkedin">LinkedIn profile</label><input id="set-linkedin" type="url" value={linkedin} onChange={(e) => setLinkedin(e.target.value)} placeholder="https://www.linkedin.com/in/your-name" aria-describedby="set-linkedin-note" /><small id="set-linkedin-note">Your profile link is shared only after you approve a reveal.</small></div>
    <ConsentSwitches points={points} onChange={setPoints} />
    {lines('sharing-error')}<div className="candidate-row between"><span className="candidate-fine">Your evidence stays private until you approve sharing.</span><button className="candidate-btn primary" disabled={busy}>Save choices</button></div>
  </form>;
}

function CompaniesTab() {
  const blocks = useQuery(api.candidate.blocks.list, {}) as Blocks | undefined;
  const log = useQuery(api.candidate.activity.accessLog, {}) as AccessEntry[] | undefined;
  const blockCompany = useMutation(api.candidate.blocks.blockCompany);
  const unblockCompany = useMutation(api.candidate.blocks.unblockCompany);
  const blockName = useMutation(api.candidate.blocks.blockName);
  const unblockName = useMutation(api.candidate.blocks.unblockName);
  const [typed, setTyped] = useState('');
  const { busy, run, lines } = useFeedback();
  if (!blocks || !log) return <p className="candidate-loading" role="status">Loading…</p>;
  // Companies the candidate knows of: those in their access log, plus any they blocked.
  const known = new Map<string, { name: string; lastAt: number | null; blockedBy: AccessEntry['blockedBy'] }>();
  for (const entry of log) if (entry.companyId && !known.has(entry.companyId)) known.set(entry.companyId, { name: entry.companyName ?? 'A company', lastAt: entry.at, blockedBy: entry.blockedBy });
  for (const company of blocks.companies) known.set(company.companyId, { name: company.name ?? 'A company', lastAt: known.get(company.companyId)?.lastAt ?? null, blockedBy: 'company' });
  const rows = [...known.entries()];
  return <div className="candidate-sheet" aria-labelledby="companies-heading"><h2 id="companies-heading">Companies</h2><p className="candidate-fine">Blocking a company ends any access it has to your profile and stops future reveals. It doesn’t undo identity that was already revealed.</p>
    <div className="candidate-co-list">
      {rows.map(([id, row]) => <div className="candidate-co-row" key={id}><div><strong>{row.name}</strong><span>{row.blockedBy === 'name' ? 'Blocked by name' : row.lastAt ? `Last saw your work ${dateOf(row.lastAt)}` : 'Blocked'}</span></div><span className={`candidate-badge ${row.blockedBy ? 'suggested' : 'approved'}`}>{row.blockedBy ? 'Blocked' : 'Allowed'}</span>{row.blockedBy === 'name' ? null : row.blockedBy
        ? <button className="candidate-btn" disabled={busy} onClick={() => void run(() => unblockCompany({ companyId: id }), `Unblocked ${row.name}.`)}>Unblock<span className="candidate-sr"> {row.name}</span></button>
        : <button className="candidate-btn" disabled={busy} onClick={() => void run(() => blockCompany({ companyId: id }), `Blocked ${row.name}. They can no longer see you.`)}>Block<span className="candidate-sr"> {row.name}</span></button>}</div>)}
      {blocks.names.map((row) => <div className="candidate-co-row" key={row.nameKey}><div><strong>{row.name}</strong><span>Blocked by name</span></div><span className="candidate-badge suggested">Blocked</span><button className="candidate-btn" disabled={busy} onClick={() => void run(() => unblockName({ nameKey: row.nameKey }), `Unblocked ${row.name}.`)}>Unblock<span className="candidate-sr"> {row.name}</span></button></div>)}
      {!rows.length && !blocks.names.length && <p className="candidate-fine">No company has seen your work yet.</p>}
    </div>
    <form className="candidate-row candidate-block-form" onSubmit={(e) => { e.preventDefault(); const name = typed.trim(); void run(async () => {
      if (!name) return 'Enter a company name.';
      const result = await blockName({ name });
      if (result.status === 'already_blocked') return `${name} is already blocked.`;
      setTyped('');
    }, `Blocked ${name}. They can no longer see you.`); }}>
      <input className="candidate-input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Block a company by name" aria-label="Company name" maxLength={100} aria-describedby="block-error" /><button className="candidate-btn" disabled={busy}>Block</button>
    </form>{lines('block-error')}
  </div>;
}

function NotificationsTab() {
  const saved = useQuery(api.candidate.notifications.get, {}) as Prefs | undefined;
  const save = useMutation(api.candidate.notifications.save);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const { busy, run, lines } = useFeedback();
  useEffect(() => { if (saved && !prefs) setPrefs(saved); }, [saved, prefs]);
  if (!prefs) return <p className="candidate-loading" role="status">Loading…</p>;
  const toggle = (kind: keyof Prefs, channel: keyof Channels, on: boolean) => setPrefs({ ...prefs, [kind]: { ...prefs[kind], [channel]: on } });
  return <form className="candidate-sheet" aria-labelledby="notif-heading" onSubmit={(e) => { e.preventDefault(); void run(() => save({ prefs }), 'Preferences saved.'); }}>
    <h2 id="notif-heading">What reaches you, and where</h2><p className="candidate-fine">Choose in-app, email or both for each kind of update.</p>
    <div className="candidate-matrix-wrap"><table className="candidate-matrix"><caption className="candidate-sr">Notification preferences</caption><thead><tr><th scope="col">Update</th><th scope="col">In-app</th><th scope="col">Email</th></tr></thead><tbody>{NOTIFICATION_ORDER.map((kind) => <tr key={kind}><th scope="row">{NOTIFICATION_COPY[kind]!.title}<small>{NOTIFICATION_COPY[kind]!.detail}</small></th>{(['app', 'email'] as const).map((channel) => <td key={channel}><input type="checkbox" checked={prefs[kind][channel]} onChange={(e) => toggle(kind, channel, e.target.checked)} aria-label={`${NOTIFICATION_COPY[kind]!.title} ${channel === 'app' ? 'in-app' : 'by email'}`} /></td>)}</tr>)}</tbody></table></div>
    <p className="candidate-fine">Always sent by email, whatever you choose: {ALWAYS_SENT.join('; ')}.</p>
    {lines('notif-error')}<div className="candidate-row end"><button className="candidate-btn primary" disabled={busy}>Save preferences</button></div>
  </form>;
}

function DataTab() {
  const convex = useConvex();
  const requests = useQuery(api.candidate.requests.list, {}) as Request[] | undefined;
  const receipts = useQuery(api.candidate.receipts.list, {}) as Receipt[] | undefined;
  const create = useMutation(api.candidate.requests.create);
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<'review' | 'correct'>('review');
  const [about, setAbout] = useState('');
  const [detail, setDetail] = useState('');
  const exporting = useFeedback();
  const requesting = useFeedback();

  async function download() {
    const data = await convex.query(api.candidate.exportData.exportData, {});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    link.download = 'truthboard-export.json';
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return <div className="candidate-stack">
    <div className="candidate-sheet" aria-labelledby="export-heading"><h2 id="export-heading">Export your data</h2><p className="candidate-fine">Download a copy of your profile, evidence, sharing choices, requests and activity.</p><button className="candidate-btn" disabled={exporting.busy} onClick={() => void exporting.run(download, 'Export downloaded.')}>Download export</button>{exporting.lines('export-error')}</div>
    <div className="candidate-sheet" aria-labelledby="requests-heading"><div className="candidate-row between"><div><h2 id="requests-heading">Reviews and requests</h2><p className="candidate-fine">Ask for a human review or a correction.</p></div><button className="candidate-btn" aria-expanded={open} onClick={() => setOpen(!open)}>New request</button></div>
      {open && <form className="candidate-request-form" aria-label="New request" onSubmit={(e) => { e.preventDefault(); void requesting.run(async () => { await create({ type, detail, ...(about ? { receiptId: about as Id<'receipts'> } : {}) }); setDetail(''); setAbout(''); setOpen(false); }, 'Your request has been sent.'); }}>
        <p className="candidate-fine">A person on the team that runs this Truthboard reads each request.</p>
        <fieldset className="candidate-choices"><legend className="candidate-sr">Request type</legend>{(['review', 'correct'] as const).map((value) => <label className="candidate-choice" key={value}><input type="radio" name="request-type" value={value} checked={type === value} onChange={() => setType(value)} /><span><strong>{REQUEST_COPY[value]!.title}</strong><small>{REQUEST_COPY[value]!.detail}</small></span></label>)}</fieldset>
        <div className="candidate-field"><label htmlFor="request-about">About</label><select id="request-about" value={about} onChange={(e) => setAbout(e.target.value)}><option value="">Whole profile</option>{(receipts ?? []).filter((r) => r.state !== 'withdrawn').map((r) => <option key={r._id} value={r._id}>{r.claim}</option>)}</select></div>
        <div className="candidate-field"><label htmlFor="request-detail">Details</label><textarea id="request-detail" rows={4} maxLength={2000} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="What should the reviewer know?" aria-describedby="request-error" /></div>
        <div className="candidate-row end"><button type="button" className="candidate-btn quiet" onClick={() => setOpen(false)}>Cancel</button><button className="candidate-btn primary" disabled={requesting.busy}>Send request</button></div>
      </form>}
      {requesting.lines('request-error')}
      <div className="candidate-co-list">{requests === undefined ? <p className="candidate-loading" role="status">Loading…</p> : requests.length ? requests.map((r) => <div className="candidate-co-row" key={r.id}><div><strong>{REQUEST_COPY[r.type]!.title}</strong><span>{r.detail}</span><span>{dateOf(r.createdAt)}</span></div><span className="candidate-badge">{r.status === 'open' ? 'Open' : r.status}</span></div>) : <p className="candidate-fine">No requests yet.</p>}</div>
    </div>
    <div className="candidate-sheet candidate-danger" aria-labelledby="delete-heading"><h2 id="delete-heading">Delete your account</h2><p className="candidate-fine">Delete your profile and evidence. Recruiter access ends, and any active reveal access is revoked. Account deletion is not available yet.</p><button className="candidate-btn" disabled>Delete account</button></div>
  </div>;
}

/** The candidate's access log: which company saw their work, how and when. */
export function Activity() {
  const log = useQuery(api.candidate.activity.accessLog, {}) as AccessEntry[] | undefined;
  const blockCompany = useMutation(api.candidate.blocks.blockCompany);
  const unblockCompany = useMutation(api.candidate.blocks.unblockCompany);
  const { busy, run, lines } = useFeedback();
  return <CandidatePage current="activity" title="Activity" lead="Every time a company opens your work or reveals you, it’s logged here."><div className="candidate-sheet" aria-labelledby="access-heading"><h2 id="access-heading">Access log</h2>
    {log === undefined ? <p className="candidate-loading" role="status">Loading…</p> : log.length ? <ol className="candidate-timeline">{log.map((entry) => <li key={entry.id} className="candidate-co-row"><div><strong>{entry.companyName ?? 'A company'}</strong><span>{ACCESS_LABEL[entry.kind] ?? 'Accessed your profile'} · <time dateTime={new Date(entry.at).toISOString()}>{dateOf(entry.at)}</time></span></div>{entry.blockedBy === 'name' ? <span className="candidate-badge suggested">Blocked by name</span> : entry.companyId && (entry.blocked
      ? <><span className="candidate-badge suggested">Blocked</span><button className="candidate-btn" disabled={busy} onClick={() => void run(() => unblockCompany({ companyId: entry.companyId! }), `Unblocked ${entry.companyName ?? 'the company'}.`)}>Unblock<span className="candidate-sr"> {entry.companyName}</span></button></>
      : <button className="candidate-btn" disabled={busy} onClick={() => void run(() => blockCompany({ companyId: entry.companyId! }), `Blocked ${entry.companyName ?? 'the company'}. They can no longer see you.`)}>Block<span className="candidate-sr"> {entry.companyName}</span></button>)}</li>)}</ol> : <p className="candidate-fine">No company has opened your work yet. When one does, you’ll see it here.</p>}
    {lines('activity-error')}
  </div><PrivacyRecords /></CandidatePage>;
}

/** (RC1) The candidate's own policy acceptances and Global Privacy Control record, newest first. Also in the export. */
function PrivacyRecords() {
  const records = useQuery(api.policy.policies.records, {});
  if (records === undefined) return null;
  const rows = [
    ...records.acceptances.map((a) => ({ key: `${a.kind}-${a.version}-${a.at}`, text: acceptedLine(a.kind, a.version), at: a.at })),
    ...(records.globalPrivacyControl ? [{ key: 'gpc', text: GPC_LINE, at: records.globalPrivacyControl.at }] : []),
  ].sort((x, y) => y.at - x.at);
  return <section className="candidate-sheet" aria-labelledby="privacy-heading"><h2 id="privacy-heading">Privacy</h2>
    {rows.length ? <ol className="candidate-timeline">{rows.map((row) => <li key={row.key} className="candidate-co-row"><div><strong>{row.text}</strong><span><time dateTime={new Date(row.at).toISOString()}>{dateOf(row.at)}</time></span></div></li>)}</ol>
      : <p className="candidate-fine">Policy acceptances and privacy signals from your browser are recorded here.</p>}
  </section>;
}

