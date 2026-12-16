'use client';

import { api } from '../../../../convex/_generated/api';
import type { Id } from '../../../../convex/_generated/dataModel';
import { useMutation, useQuery } from 'convex/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { candidateErrorMessage } from '../../lib/candidate/errors';
import { uploadToConvex } from '../../lib/candidate/upload-transport';
import { VisibilityNotice } from './candidate-frame';
import { InviteBanners } from './invite-banners';
import { AccountMenu } from '../workspace/top-bar';

type Source = { _id: Id<'sources'>; kind: string; status: string; url?: string; originalName?: string; failureMessage?: string };
type Excerpt = { _id: Id<'excerpts'>; sourceId: Id<'sources'>; text: string; location: string };
type Receipt = { _id: Id<'receipts'>; sourceId: Id<'sources'>; excerptIds: Id<'excerpts'>[]; version: number; state: string; claim: string; viewHash: string; validation: unknown; check?: { version: number; status: string } };
type Preview = { receiptId: Id<'receipts'>; state: string; version: number; claim: string; viewHash: string; current: boolean; validated: boolean; excerpts: { id: Id<'excerpts'>; location: string; text: string }[] };
type Capacity = { approvedCount: number; limit: number; ok: boolean; reason?: string };
type Tab = 'library' | 'preview' | 'scores';
const statusLabel: Record<string, string> = { approved: 'Shared', suggested: 'Needs your review', blocked: 'Needs channel link', pending: 'Reading link', rejected: 'Archived', withdrawn: 'Withdrawn', invalidated: 'No longer current' };
const sourceLabel = (source?: Source) => source?.kind === 'document' ? source.originalName || 'Uploaded document' : source?.kind === 'video-link' ? 'Video link' : source?.kind === 'github' || source?.kind === 'gitlab' ? 'Code repository' : 'Public link';
// Why a suggested receipt is not validated yet. Each outcome is the server's, recorded for this exact version.
const checkLabel: Record<string, string> = {
  checking: 'Checking this evidence…',
  unavailable: 'We couldn’t check this evidence right now.',
  masking_refused: 'We couldn’t send this evidence for checking: it mentions a web address, email or name we keep private. Edit the claim or excerpts, or check again.',
  unsupported: 'The excerpts don’t clearly support this claim. Edit the claim to match what they show.',
};
const canCheckAgain = (status?: string) => status === 'unavailable' || status === 'masking_refused';
const sourceStatus: Record<string, string> = { pending: 'Pending', ingested: 'Ingested', failed: 'Failed', unreadable: 'Unreadable', stale: 'Out of date', removed: 'Removed' };

export function CandidateWorkspace() {
  const sources = useQuery(api.candidate.sources.list, {}) as Source[] | undefined;
  const excerpts = useQuery(api.candidate.excerpts.list, {}) as Excerpt[] | undefined;
  const receipts = useQuery(api.candidate.receipts.list, {}) as Receipt[] | undefined;
  const capacity = useQuery(api.candidate.receipts.checkApprovalCapacity, {}) as Capacity | undefined;
  const addLink = useMutation(api.candidate.sources.addLink);
  const refresh = useMutation(api.candidate.sources.refresh);
  const remove = useMutation(api.candidate.sources.remove);
  const requestUpload = useMutation(api.candidate.documents.requestUpload);
  const registerUpload = useMutation(api.candidate.documents.registerUpload);
  const approve = useMutation(api.candidate.receipts.approve);
  const reject = useMutation(api.candidate.receipts.reject);
  const withdraw = useMutation(api.candidate.receipts.withdraw);
  const revise = useMutation(api.candidate.receipts.revise);
  const checkAgain = useMutation(api.candidate.receipts.checkAgain);
  const [tab, setTab] = useState<Tab>('library');
  const [filter, setFilter] = useState<'all' | 'suggested' | 'approved'>('all');
  const [adding, setAdding] = useState(false);
  const addTrigger = useRef<HTMLButtonElement>(null);
  const addPanel = useRef<HTMLElement>(null);
  const [url, setUrl] = useState('');
  const [selectedReceipt, setSelectedReceipt] = useState<Id<'receipts'> | null>(null);
  const [editing, setEditing] = useState<Receipt | null>(null);
  const [claim, setClaim] = useState('');
  const [chosenExcerpts, setChosenExcerpts] = useState<Id<'excerpts'>[]>([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useQuery(api.candidate.receipts.preview, selectedReceipt ? { receiptId: selectedReceipt } : 'skip') as Preview | undefined;

  useEffect(() => {
    if (!adding) return;
    const panel = addPanel.current;
    const focusable = () => panel?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href]') ?? [];
    focusable()[0]?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') { setAdding(false); addTrigger.current?.focus(); }
      if (event.key === 'Tab') {
        const items = [...focusable()];
        if (!items.length) return;
        if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items.at(-1)?.focus(); }
        else if (!event.shiftKey && document.activeElement === items.at(-1)) { event.preventDefault(); items[0]?.focus(); }
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [adding]);

  const bySource = useMemo(() => new Map((sources ?? []).map((source) => [source._id, source])), [sources]);
  const byExcerpt = useMemo(() => new Map((excerpts ?? []).map((excerpt) => [excerpt._id, excerpt])), [excerpts]);
  const groups = useMemo(() => {
    const grouped = new Map<string, Source[]>();
    for (const source of sources ?? []) {
      if (source.status === 'removed') continue;
      const label = source.kind === 'document' ? 'Documents' : source.kind === 'github' || source.kind === 'gitlab' ? 'Code repositories' : source.kind === 'video-link' ? 'Videos' : 'Public links';
      grouped.set(label, [...(grouped.get(label) ?? []), source]);
    }
    return [...grouped.entries()];
  }, [sources]);
  const approved = (receipts ?? []).filter((receipt) => receipt.state === 'approved');
  const shownReceipts = tab === 'preview' ? approved : (receipts ?? []).filter((receipt) => filter === 'all' || receipt.state === filter);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(success); }
    catch (cause) { setError(candidateErrorMessage(cause)); }
    finally { setBusy(false); }
  }

  async function submitLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await run(async () => { await addLink({ url: url.trim() }); setUrl(''); }, 'Link added. We’re reading the public page.');
  }

  async function submitFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true); setError(''); setNotice('Uploading your file…');
    try {
      const uploadUrl = await requestUpload({});
      const result = await uploadToConvex(uploadUrl, process.env.NEXT_PUBLIC_CONVEX_URL ?? '', file);
      if (!result.ok) throw new Error(result.code);
      const registered = await registerUpload({ storageId: result.storageId as Id<'_storage'>, fileName: file.name });
      if (registered.status === 'rejected') {
        setNotice(registered.reason === 'file_too_large' ? 'This file is too large to add.' : 'This file could not be added.');
      } else setNotice('File added. It’s being read now.');
    } catch (cause) { setNotice(''); setError(candidateErrorMessage(cause)); }
    finally { setBusy(false); event.target.value = ''; }
  }

  function openEdit(receipt: Receipt) {
    setEditing(receipt); setClaim(receipt.claim); setChosenExcerpts(receipt.excerptIds); setError(''); setNotice('');
  }
  function openPreview(receipt: Receipt) { setSelectedReceipt(receipt._id); setTab('preview'); }
  const todo = (receipts ?? []).filter((receipt) => receipt.state === 'suggested');
  return <main className="candidate-shell"><header className="candidate-top"><a className="candidate-brand" href="/">truthboard</a><nav aria-label="Candidate navigation"><button type="button" aria-current={tab === 'library' ? 'page' : undefined} onClick={() => setTab('library')}>My evidence</button><button type="button" onClick={() => setTab('preview')}>Preview</button><a href="/candidate/activity">Activity</a></nav><AccountMenu extra={<a role="menuitem" href="/candidate/settings/profile">Settings</a>} /></header>
    <div className="candidate-content"><VisibilityNotice /><InviteBanners />
      <div className="candidate-head"><div><h1>{tab === 'preview' ? 'What recruiters see' : tab === 'scores' ? 'My scores' : 'Your evidence'}</h1><p>{tab === 'preview' ? 'Preview your approved work and its assessment as recruiters will see it.' : `${approved.length} ${approved.length === 1 ? 'sample' : 'samples'} shared with recruiters, ${todo.length} waiting for you.`}</p></div>{tab === 'library' && <div className="candidate-head-actions"><button className="candidate-btn" type="button" onClick={() => { setSelectedReceipt(approved[0]?._id ?? null); setTab('preview'); }}>Preview as recruiter</button><button ref={addTrigger} className="candidate-btn primary" type="button" onClick={() => setAdding(true)}>Add evidence</button></div>}</div>
      <div className="candidate-split"><section className="candidate-main" aria-label="Candidate evidence">
        {tab === 'library' ? <nav className="candidate-tabs" aria-label="Evidence status">{([['all','All',(receipts ?? []).length],['suggested','Needs review',todo.length],['approved','Shared',approved.length]] as const).map(([value,label,count]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}<i>{count}</i></button>)}</nav> : tab === 'preview' ? <nav className="candidate-tabs preview-tabs" aria-label="Preview"><button type="button" onClick={() => setTab('preview')}>Overview</button><button type="button" onClick={() => setTab('scores')}>My scores</button><button type="button" onClick={() => setTab('preview')}>Evidence</button></nav> : <nav className="candidate-tabs preview-tabs" aria-label="Preview"><button type="button" onClick={() => setTab('preview')}>Overview</button><button type="button" aria-current="page">My scores</button><button type="button" onClick={() => setTab('preview')}>Evidence</button></nav>}
        {tab === 'preview' && <div className="candidate-preview-note">Only approved excerpts are shown here. Source names and links stay hidden from recruiters until a reveal.</div>}
        {tab === 'library' && todo[0] && <div className="candidate-next"><div><strong>{todo[0].claim} is ready for your review</strong><span>Check the excerpt, then approve it for recruiters.</span></div><button className="candidate-btn primary" onClick={() => openPreview(todo[0])}>Review</button></div>}
        {tab === 'scores' && <div className="candidate-empty"><h2>My scores</h2><p>Assessments will appear here when they’re available.</p><p>Request a human review or correction from any requirement under My scores.</p><a className="candidate-btn" href="/candidate/settings/data">Ask for a review</a></div>}
        {tab !== 'scores' && tab === 'preview' && (selectedReceipt ? preview ? <article className="candidate-card" aria-label="Recruiter preview"><div className="candidate-card-head"><div className="candidate-card-title"><h2>{preview.claim}</h2><p className="candidate-meta">Version {preview.version}</p></div><span className={`candidate-badge ${preview.state}`}>{statusLabel[preview.state] ?? preview.state}</span></div>{preview.excerpts.map((excerpt) => <blockquote className="candidate-quote" key={excerpt.id}><span>{excerpt.text}</span><small>{excerpt.location}</small></blockquote>)}{!preview.current && <p role="alert">This receipt changed. Review the updated preview before approving.</p>}{preview.current && preview.state === 'suggested' && !preview.validated && <p className="candidate-meta">This evidence is awaiting server validation. You can approve it once the check has passed.</p>}<div className="candidate-actions">{preview.state === 'suggested' && <button className="candidate-btn primary" disabled={busy || !preview.current || !preview.validated || capacity?.ok === false} title={!preview.current ? 'This receipt changed.' : !preview.validated ? 'This evidence is awaiting server validation.' : capacity?.ok === false ? 'Approval capacity reached.' : undefined} onClick={() => void run(() => approve({ receiptId: preview.receiptId, viewHash: preview.viewHash }), 'Evidence approved and shared.')}>Approve and share</button>}</div></article> : <p role="status">Loading exact preview…</p> : <div className="candidate-first"><h2>Choose evidence to preview</h2><p>Open a receipt in your evidence library to see the exact recruiter view.</p></div>)}
        {tab !== 'scores' && tab !== 'preview' && (shownReceipts.length ? <div className="candidate-stack">{shownReceipts.map((receipt) => {
          const source = bySource.get(receipt.sourceId);
          const check = receipt.state === 'suggested' && !receipt.validation && receipt.check?.version === receipt.version ? receipt.check.status : undefined;
          return <article className="candidate-card" data-state={receipt.state} key={receipt._id}>
            <div className="candidate-card-head"><span className={`candidate-source-icon ${source?.kind ?? ''}`} aria-hidden="true">{source?.kind === 'video-link' ? '▶' : source?.kind === 'document' ? '▤' : source?.kind === 'github' || source?.kind === 'gitlab' ? '⌘' : '↗'}</span><div className="candidate-card-title"><h2>{receipt.claim}</h2><p className="candidate-meta">{sourceLabel(source)} · Version {receipt.version}</p></div><span className={`candidate-badge ${receipt.state}`}>{statusLabel[receipt.state] ?? 'Evidence status'}</span></div>
            {(receipt.excerptIds ?? []).map((id) => { const excerpt = byExcerpt.get(id); return excerpt && <blockquote className="candidate-quote" key={id}>{excerpt.text}<small>{excerpt.location}</small></blockquote>; })}
            {check && checkLabel[check] && <p className="candidate-meta" data-check={check}>{checkLabel[check]}</p>}
            <div className="candidate-actions"><button className="candidate-btn quiet" type="button" onClick={() => openPreview(receipt)}>Preview exact view</button>
              {receipt.state === 'suggested' && <><button className="candidate-btn primary" disabled={busy || !receipt.validation || capacity?.ok === false} title={!receipt.validation ? 'This evidence is awaiting server validation.' : capacity?.ok === false ? 'Approval capacity reached.' : undefined} onClick={() => openPreview(receipt)}>Review and approve</button><button className="candidate-btn quiet" disabled={busy} onClick={() => void run(() => reject({ receiptId: receipt._id }), 'Evidence archived.')}>Archive</button><button className="candidate-btn" disabled={busy || !receipt.excerptIds.length} onClick={() => openEdit(receipt)}>Edit</button>{canCheckAgain(check) && <button className="candidate-btn quiet" disabled={busy} onClick={() => void run(() => checkAgain({ receiptId: receipt._id }), 'Checking this evidence again.')}>Check again</button>}</>}
              {receipt.state === 'approved' && <><button className="candidate-btn" disabled={busy} onClick={() => openEdit(receipt)}>Edit</button><button className="candidate-btn" disabled={busy} onClick={() => void run(() => withdraw({ receiptId: receipt._id }), 'Evidence withdrawn.')}>Withdraw</button></>}
            </div>
          </article>;
        })}</div> : <div className="candidate-first"><h2>Add your first piece of work</h2><p>Link a repository, project walkthrough, or write-up. Suggestions will appear once your evidence has been reviewed.</p></div>)}
        {tab === 'library' && adding && <section ref={addPanel} className="candidate-first candidate-add-panel" role="dialog" aria-modal="true" aria-labelledby="add-evidence-heading"><button className="candidate-panel-close" aria-label="Close Add evidence" onClick={() => { setAdding(false); addTrigger.current?.focus(); }}>×</button><h2 id="add-evidence-heading">Add evidence</h2><form onSubmit={submitLink}><div className="candidate-field"><label htmlFor="add-link">Public link</label><input id="add-link" type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://example.com/work" required aria-describedby="candidate-feedback" /></div><button className="candidate-btn primary" disabled={busy}>Add link</button></form><div className="candidate-field"><label htmlFor="candidate-upload">Plain text or Markdown file</label><input id="candidate-upload" type="file" accept=".txt,.md,text/plain,text/markdown" disabled={busy} aria-describedby="upload-note" onChange={(event) => void submitFile(event)} /><small id="upload-note">PDF uploads are not available yet. Text and Markdown files are checked when added.</small></div></section>}
        {tab === 'library' && <section className="candidate-first candidate-sources" aria-labelledby="sources-heading"><h2 id="sources-heading">Source library</h2>{groups.length ? groups.map(([label, rows]) => <section className="candidate-source-group" key={label}><h3>{label}</h3>{rows.map((source) => <article className="candidate-source" key={source._id}><div className="candidate-card-head"><div className="candidate-card-title"><h4>{sourceLabel(source)}</h4><p className="candidate-meta">{sourceStatus[source.status] ?? source.status}</p></div></div>{source.failureMessage && <p className="candidate-meta">{source.failureMessage}</p>}<div className="candidate-source-excerpts">{(excerpts ?? []).filter((excerpt) => excerpt.sourceId === source._id).map((excerpt) => <blockquote className="candidate-quote" key={excerpt._id}><span>{excerpt.text}</span><small>{excerpt.location}</small></blockquote>)}</div><div className="candidate-actions"><button className="candidate-btn" disabled={busy || source.status === 'pending' || source.kind === 'document'} onClick={() => void run(() => refresh({ sourceId: source._id }), 'Refresh requested.')}>Refresh</button><button className="candidate-btn" disabled={busy} onClick={() => void run(() => remove({ sourceId: source._id }), 'Source removed.')}>Remove</button></div></article>)}</section>) : <p>No sources yet.</p>}</section>}
      </section>
      <aside className="candidate-rail">{tab === 'preview' ? <><h2>Stays private</h2><p>Your name and photo, LinkedIn profile, channel names and source links, and names removed from excerpts stay private.</p><p className="candidate-capacity"><strong>{capacity ? `${capacity.approvedCount} of ${capacity.limit} approved` : 'Loading approval capacity…'}</strong></p></> : <>{((receipts?.length ?? 0) > 0 || approved.length > 0) && <section className="candidate-rail-block"><h2>Getting set up</h2><ul>{receipts?.length ? <li>{approved.length ? 'Sample approved' : 'Review a sample'}</li> : null}{approved.length ? <li>Preview what recruiters see</li> : null}</ul></section>}<section className="candidate-rail-block"><h2>Anonymous until you’re revealed</h2><p>Recruiters read your approved work first. Your name, profile and source links stay hidden until one of them reveals you.</p><ul><li>You approve every excerpt</li><li>Withdraw a sample at any time</li><li>Every reveal is logged for you</li></ul><a className="candidate-link" href="/candidate/settings/sharing">Sharing choices</a></section><button className="candidate-tip" onClick={() => setAdding(true)}>What makes strong evidence</button><p className="candidate-footnote">{capacity ? `${capacity.approvedCount} of ${capacity.limit} approved. ` : ''}Only evidence you approve is shared. Up to {capacity?.limit ?? '…'} samples. Several samples from one channel count as one source.</p></>}</aside></div>
      {tab === 'library' && <footer className="candidate-footer">Evidence first. People decide.</footer>}
      {editing && <section className="candidate-first" aria-labelledby="edit-heading"><h2 id="edit-heading">Edit receipt</h2><p>Saving creates a new version and clears its approval. You’ll review the new preview again before sharing.</p><form onSubmit={(event) => { event.preventDefault(); void run(async () => { await revise({ receiptId: editing._id, claim: claim.trim(), excerptIds: chosenExcerpts }); setEditing(null); setSelectedReceipt(editing._id); setTab('preview'); }, 'Changes saved. Review the new version before sharing.'); }}><div className="candidate-field"><label htmlFor="edit-claim">Claim</label><input id="edit-claim" value={claim} onChange={(event) => setClaim(event.target.value)} required /></div><fieldset className="candidate-field"><legend>Evidence excerpts</legend>{editing.excerptIds.map((id) => { const excerpt = byExcerpt.get(id); return excerpt && <label className="candidate-check" key={id}><input type="checkbox" checked={chosenExcerpts.includes(id)} onChange={(event) => setChosenExcerpts((current) => event.target.checked ? [...current, id] : current.filter((item) => item !== id))} /><span>{excerpt.text}</span></label>; })}</fieldset><div className="candidate-actions"><button className="candidate-btn primary" disabled={busy || chosenExcerpts.length === 0}>Save and review</button><button className="candidate-btn" type="button" onClick={() => setEditing(null)}>Cancel</button></div></form></section>}
      <p className="candidate-feedback" id="candidate-feedback" role={error ? 'alert' : 'status'} aria-live="polite">{error || notice}</p>
    </div>
  </main>;
}
