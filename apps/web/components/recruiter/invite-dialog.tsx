'use client';

import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../../../../convex/_generated/api';
import { HIDDEN_NOTE, OPENED_NOTE, SOURCE_KIND_OPTIONS, inviteErrorMessage, linkCounts, plural, referrerCounts, sharedFigure } from '../../lib/invite/invite-copy';
import { Dialog } from './frame';

type InviteView = FunctionReturnType<typeof api.employer.invites.home>;
type OwnReferral = FunctionReturnType<typeof api.employer.invites.referral>;

/** The page's own origin, for the links the server composes; read after mount so the server render matches. */
function useOrigin(): string | null {
  const [origin, setOrigin] = useState<string | null>(null);
  useEffect(() => setOrigin(window.location.origin), []);
  return origin;
}

function copyText(text: string, done: string, say: (s: string) => void) {
  const fallback = () => say('Copy isn’t available here. Select the text and copy it.');
  try { navigator.clipboard.writeText(text).then(() => say(done), fallback); } catch { fallback(); }
}

/**
 * I1: the job editor's invite card (prototype `inviteRail`): the job's totals and the dialog. Totals only: no one who
 * responded is ever listed, and a small shared count (or a total that would give one away) is hidden.
 */
export function InviteRail({ jobId }: { jobId: string }) {
  const origin = useOrigin();
  const view = useQuery(api.employer.invites.home, origin ? { jobId, origin } : 'skip');
  const [open, setOpen] = useState(false);
  if (!view) return null;
  const shared = sharedFigure(view.totals.shared, view.totals.sharedMore);
  return <div className="rc-rail-card rc-invite-mini">
    <h3>Invite your applicants</h3>
    <p className="rc-fine">Send one link to everyone who applied. They choose what to share.</p>
    <p className="rc-invite-funnel"><span><b>{view.totals.opened}</b> opened</span><span><b>{view.totals.started}</b> started</span>{shared === null ? <span title={HIDDEN_NOTE}>Shared hidden</span> : <span><b>{shared}</b> shared</span>}</p>
    <button type="button" className="rc-btn wide" onClick={() => setOpen(true)}>{view.open ? 'Invite applicants' : 'Invite totals'}</button>
    {open && origin && <InviteDialog jobId={jobId} origin={origin} view={view} onClose={() => setOpen(false)} />}
  </div>;
}

function InviteDialog({ jobId, origin, view, onClose }: { jobId: string; origin: string; view: InviteView; onClose: () => void }) {
  const ensure = useMutation(api.employer.invites.ensure);
  const [note, setNote] = useState('');
  const plain = view.links.find((l) => l.kind === 'ats') ?? null;
  useEffect(() => { if (view.open && !plain) void ensure({ jobId }).catch(() => undefined); }, [view.open, plain, ensure, jobId]);
  const shared = sharedFigure(view.totals.shared, view.totals.sharedMore);
  return <Dialog title="Invite your applicants" id="invite-heading" onClose={onClose} className="rc-invite-dialog">
    <p className="rc-sr" role="status" aria-live="polite">{note}</p>
    {!view.open && <p className="rc-callout"><span>This invite isn’t active: the job isn’t published, or the company isn’t approved. Its links open nothing until it is.</span></p>}
    <div className="rc-invite-cols"><div className="rc-invite-col">
      <p>Send one link to everyone who applied for <strong>{view.jobTitle}</strong>. They choose what work to share. You read it before you see who they are.</p>
      <div className="rc-invite-stats"><div><b>{view.totals.opened}</b><span>Opened the link</span></div><div><b>{view.totals.started}</b><span>Started</span></div><div title={shared === null ? HIDDEN_NOTE : undefined}><b>{shared ?? 'Hidden'}</b><span>Shared work</span></div></div>
      <p className="rc-fine">{OPENED_NOTE}</p>
      {shared === null && view.totals.started > 0 && <p className="rc-fine">{HIDDEN_NOTE}</p>}
      {plain && view.open && <div className="rc-field"><label htmlFor="invite-link">Invite link</label><span className="rc-copy-row"><input className="rc-input" id="invite-link" readOnly value={plain.url} /><button type="button" className="rc-btn small" onClick={() => copyText(plain.url, 'Invite link copied.', setNote)}>Copy link</button></span></div>}
      <SourceLinks jobId={jobId} view={view} say={setNote} />
      {view.open && <EmailInvites jobId={jobId} origin={origin} emailed={view.emailed} />}
    </div><div className="rc-invite-col">
      {view.message && <div className="rc-field">
        <div className="rc-row between"><label htmlFor="invite-msg">Message for your ATS auto-reply or applicant email</label><button type="button" className="rc-btn small" onClick={() => copyText(view.message!.body, 'Message copied.', setNote)}>Copy message</button></div>
        <textarea className="rc-input rc-invite-msg" id="invite-msg" rows={10} readOnly value={view.message.body} />
        <small className="rc-fine">The last paragraph is required: taking part is optional, and there’s another way to show skills.</small>
      </div>}
      <Referral jobId={jobId} origin={origin} say={setNote} />
    </div></div>
    <p className="rc-callout"><span>You’ll see totals, not who responded. People who share join your review list in the usual order, with names hidden until you choose Interested.</span></p>
    <div className="rc-dialog-foot">
      {plain && view.open && <a className="rc-btn quiet" href={plain.url} target="_blank" rel="noopener">Preview what applicants see</a>}
      <button type="button" className="rc-btn primary" onClick={onClose}>Done</button>
    </div>
  </Dialog>;
}

/** Links by source (prototype `srcLinksBlock`): every link opens the same invite; totals per link, never who used which. */
function SourceLinks({ jobId, view, say }: { jobId: string; view: InviteView; say: (s: string) => void }) {
  const add = useMutation(api.employer.invites.addSource);
  const remove = useMutation(api.employer.invites.removeSource);
  const [kind, setKind] = useState('board');
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setError('');
    try {
      await add({ jobId, kind, label });
      setLabel('');
      say(`${SOURCE_KIND_OPTIONS.find(([k]) => k === kind)?.[1] ?? 'Source'} link added.`);
    } catch (cause) { setError(inviteErrorMessage(cause)); }
  }
  async function drop(linkId: string) {
    setError('');
    try { await remove({ jobId, linkId }); say('Link removed. It no longer opens the invite.'); } catch (cause) { setError(inviteErrorMessage(cause)); }
  }
  const anyHidden = view.links.some((l) => l.shared === null) || view.referrals?.shared === null;
  return <div className="rc-src-block">
    <h3>Links by source</h3>
    <p className="rc-fine">Every link opens the same invite. You see totals per link, never who used which.</p>
    <ul className="rc-src-list">
      {view.links.map((l) => <li key={l.id} className="rc-src-item">
        <div className="rc-row between"><strong>{l.label}</strong><small>{linkCounts(l)}</small></div>
        {l.kind === 'ats' ? <small className="rc-fine">Uses the invite link above.</small> : view.open && <span className="rc-copy-row">
          <input className="rc-input" readOnly aria-label={`${l.label} link`} value={l.url} />
          <button type="button" className="rc-btn small" onClick={() => copyText(l.url, 'Link copied.', say)}>Copy link</button>
          {l.removable && <button type="button" className="rc-btn quiet small" aria-label={`Remove ${l.label}`} onClick={() => void drop(l.id)}>Remove</button>}
        </span>}
      </li>)}
      {view.referrals && <li className="rc-src-item"><div className="rc-row between"><strong>Team referrals ({plural(view.referrals.links, 'link')})</strong><small>{linkCounts(view.referrals)}</small></div></li>}
    </ul>
    {anyHidden && <p className="rc-fine">{HIDDEN_NOTE}</p>}
    {view.open && <form className="rc-src-add" onSubmit={(e) => void submit(e)}>
      <div className="rc-field"><label htmlFor="src-kind">Kind</label><select id="src-kind" value={kind} onChange={(e) => setKind(e.target.value)}>{SOURCE_KIND_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div className="rc-field"><label htmlFor="src-label">Name <em>(optional)</em></label><input id="src-label" className="rc-input" maxLength={60} placeholder="e.g. Austin AI meetup" value={label} onChange={(e) => setLabel(e.target.value)} /></div>
      <button type="submit" className="rc-btn">+ Add link</button>
    </form>}
    <p className="rc-error" role="alert">{error}</p>
  </div>;
}

/** "Or email applicants from Truthboard": checked and counted; the list itself is never stored. */
function EmailInvites({ jobId, origin, emailed }: { jobId: string; origin: string; emailed: number }) {
  const send = useMutation(api.employer.invites.emailInvites);
  const [emails, setEmails] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault(); setError(''); setDone('');
    try {
      const { count } = await send({ jobId, emails, origin });
      setEmails('');
      setDone(`Invite recorded for ${plural(count, 'applicant')}. Email sending isn’t switched on yet, so nothing was sent.`);
    } catch (cause) { setError(inviteErrorMessage(cause)); }
  }
  return <details className="rc-invite-email"><summary>Or email applicants from Truthboard</summary>
    <form onSubmit={(e) => void submit(e)}>
      <div className="rc-field"><label htmlFor="invite-emails">Applicant emails</label>
        <textarea id="invite-emails" className="rc-input" rows={3} placeholder="One per line, or paste a column from your ATS" value={emails} onChange={(e) => setEmails(e.target.value)} />
        <small className="rc-fine">Truthboard sends the message and keeps a count only. It doesn’t store the list or tell you who responded. Sending isn’t switched on yet.{emailed > 0 ? ` ${plural(emailed, 'invite')} so far.` : ''}</small></div>
      <p className="rc-error" role="alert">{error}</p>
      <p className="rc-fine" role="status">{done}</p>
      <button className="rc-btn primary small" type="submit">Send invites</button>
    </form>
  </details>;
}

/** Refer someone (prototype `refBlock`): one personal link per member per job; counts only once no one's choice can show. */
function Referral({ jobId, origin, say }: { jobId: string; origin: string; say: (s: string) => void }) {
  const own = useQuery(api.employer.invites.referral, { jobId, origin }) as OwnReferral | undefined;
  const get = useMutation(api.employer.invites.getReferral);
  const setName = useMutation(api.employer.invites.setReferrerName);
  const [naming, setNaming] = useState(false);
  const [turningOff, setTurningOff] = useState(false);
  const [name, setNameText] = useState('');
  const [error, setError] = useState('');
  if (!own) return null;
  const link = own.link;
  async function act(run: () => Promise<unknown>, done: string) {
    setError('');
    try { await run(); say(done); return true; } catch (cause) { setError(inviteErrorMessage(cause)); return false; }
  }
  async function toggle(on: boolean) {
    if (on) { setNaming(true); return; }
    setNaming(false);
    setTurningOff(true);
    await act(() => setName({ jobId, name: null }), 'Your name is no longer shown to people you refer.');
    setTurningOff(false);
  }
  async function saveName(e: FormEvent) {
    e.preventDefault();
    if (await act(() => setName({ jobId, name }), 'People you refer can now see your name if they ask.')) { setNaming(false); setNameText(''); }
  }
  return <div className="rc-ref-block">
    <h3>Refer someone</h3>
    <p className="rc-fine">Get your own link for this job and send it yourself. Truthboard sends nothing.</p>
    {link ? <>
      <label className="rc-check"><input type="checkbox" checked={(link.named && !turningOff) || naming} onChange={(e) => void toggle(e.target.checked)} /><span>Let people I refer see my name if they ask</span></label>
      {link.named && !turningOff && link.name && !naming && <p className="rc-fine">Shown as “{link.name}”.</p>}
      {naming && <form className="rc-ref-name" onSubmit={(e) => void saveName(e)}>
        <div className="rc-field"><label htmlFor="ref-name">Name to show</label><input id="ref-name" className="rc-input" maxLength={60} value={name} onChange={(e) => setNameText(e.target.value)} /></div>
        <button type="submit" className="rc-btn small">Save name</button>
      </form>}
      <span className="rc-copy-row"><input className="rc-input" readOnly aria-label="Your referral link" value={link.url} /><button type="button" className="rc-btn small" onClick={() => copyText(link.url, 'Referral link copied.', say)}>Copy link</button></span>
      <p className="rc-fine rc-ref-counts">{referrerCounts(link.counts, link.sharedMore)}</p>
    </> : own.open
      ? <button type="button" className="rc-btn small" onClick={() => void act(() => get({ jobId }), 'Referral link ready. Send it yourself.')}>Get my referral link</button>
      : <p className="rc-fine">Referral links open once the invite is active.</p>}
    <p className="rc-error" role="alert">{error}</p>
  </div>;
}
