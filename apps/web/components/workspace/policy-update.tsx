'use client';

import { useConvex, useMutation, useQuery } from 'convex/react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '../../../../convex/_generated/api';
import { POLICY_PAGE_COPY, policyErrorMessage, updateHeading, updateLead, type PolicyKind } from '../../lib/policy/policy-copy';
import { AccountAction } from '../../app/public-shell';
import { GpcRecorder } from './gpc-recorder';

/**
 * RC1: the page the server-side gate shows instead of a workspace page while the person hasn't accepted the current
 * version of their policy (prototype claims.js `policyUpdatePage`). It shows the version the server says is current
 * and accepts exactly that one; acceptance is a click, never pre-checked. Until they accept, the server keeps a
 * candidate hidden from employers and refuses an employer user's employer operations: this page decides nothing.
 */
export function PolicyUpdate({ kind }: { kind: PolicyKind }) {
  const status = useQuery(api.policy.policies.status, {});
  const accept = useMutation(api.policy.policies.accept);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const current = status?.kind === kind ? status.current : null;

  async function onAccept() {
    if (!current) return;
    setBusy(true); setError('');
    try {
      await accept({ kind, version: current.version });
      router.refresh();
    } catch (cause) {
      setError(policyErrorMessage(cause));
      setBusy(false);
    }
  }

  const read = kind === 'candidate'
    ? <>Read the full <a className="link" href="/privacy">privacy notice</a> and <a className="link" href="/terms">candidate terms</a>.</>
    : <>Read the full <a className="link" href="/terms/employers">employer terms</a>.</>;
  return <>
    <GpcRecorder />
    <h1>{updateHeading(kind)}</h1>
    {status === undefined ? <p className="lead" role="status">Loading…</p> : !current ? <p className="lead">There’s nothing to accept right now. Refresh the page to continue.</p> : <>
      <p className="lead">{updateLead(current.version, current.effective)}</p>
      <div className="sheet sys-policy-sheet"><h2>{POLICY_PAGE_COPY.whatChanged}</h2><p>{current.summary}</p><p className="fine">{read}</p></div>
      <div id="policy-error" className="error" role="alert">{error}</div>
      <div className="row sys-actions"><button type="button" className="btn primary" disabled={busy} onClick={() => void onAccept()}>{POLICY_PAGE_COPY.accept}</button></div>
      {kind === 'candidate' ? <CandidateWayOut /> : <EmployerWayOut />}
    </>}
  </>;
}

function CandidateWayOut() {
  const convex = useConvex();
  const [error, setError] = useState('');
  async function download() {
    setError('');
    try {
      const data = await convex.query(api.candidate.exportData.exportData, {});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      link.download = 'truthboard-export.json';
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (cause) { setError(policyErrorMessage(cause)); }
  }
  return <>
    <p className="fine">{POLICY_PAGE_COPY.candidateWayOut}</p>
    <div className="row sys-actions">
      <button type="button" className="btn ghost" onClick={() => void download()}>Download my data</button>
      {/* TODO(S6): account deletion. */}
      <button type="button" className="btn ghost" disabled title="Account deletion is not available yet.">Delete my account</button>
    </div>
    <div className="error" role="alert">{error}</div>
  </>;
}

function EmployerWayOut() {
  // TODO(F1): Sign out works once sign-in opens.
  return <>
    <p className="fine">{POLICY_PAGE_COPY.employerWayOut}</p>
    <div className="row sys-actions"><AccountAction className="btn ghost">Sign out</AccountAction></div>
  </>;
}
