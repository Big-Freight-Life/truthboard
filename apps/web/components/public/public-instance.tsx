'use client';

import { ConvexHttpClient } from 'convex/browser';
import type { FunctionReference, FunctionReturnType } from 'convex/server';
import { useEffect, useState } from 'react';
import { api } from '../../../../convex/_generated/api';
import { AccountAction, Icon } from '../../app/public-shell';
import { whoRunsAnswer } from '../../lib/employers/employers-copy';
import { INCIDENT_STATUS_COPY, PART_LABEL, STATE_LABEL, STATUS_PARTS } from '../../lib/operator/instance-copy';

type PublicQuery = FunctionReference<'query', 'public', Record<string, never>>;
type Read<T> = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; value: T };

/**
 * IN1: the public instance and status readers, read once with no session, provider or key (public pages stay
 * provider-free). With no Convex URL configured, or if the read fails, the page shows its default.
 */
function usePublicQuery<Q extends PublicQuery>(query: Q): Read<FunctionReturnType<Q>> {
  const [result, setResult] = useState<Read<FunctionReturnType<Q>>>({ state: 'loading' });
  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_CONVEX_URL;
    if (!url) { setResult({ state: 'failed' }); return; }
    let live = true;
    new ConvexHttpClient(url).query(query, {}).then(
      (value) => { if (live) setResult({ state: 'ready', value }); },
      () => { if (live) setResult({ state: 'failed' }); },
    );
    return () => { live = false; };
  }, [query]);
  return result;
}

/** Landing "For teams that hire them" (public.js): on a single-company instance that is set up, sign in instead of setting up. */
export function SetupLink() {
  const instance = usePublicQuery(api.instance.settings.instance);
  const closed = instance.state === 'ready' && instance.value.runFor !== null;
  return <AccountAction className="link">{closed ? 'Sign in to hire' : 'Set up your company'} <Icon kind="arrow" /></AccountAction>;
}

/**
 * (B1) For employers' call to action (employers.js `setupCta`): "Set up your company", or on a single-company instance
 * run for a company, "Sign in to [Company]" (IN1). The server refuses a second company either way. TODO(F1): both go to
 * sign-in once it opens; until then they are previews.
 */
export function EmployerSetupCta({ className }: { className: string }) {
  const instance = usePublicQuery(api.instance.settings.instance);
  const runFor = instance.state === 'ready' ? instance.value.runFor : null;
  return <AccountAction className={className}>{runFor ? `Sign in to ${runFor.name}` : 'Set up your company'}</AccountAction>;
}

/** Who a single-company instance is run for, under the landing's hiring links (public.js). Nothing otherwise. */
export function RunForLine() {
  const instance = usePublicQuery(api.instance.settings.instance);
  if (instance.state !== 'ready' || !instance.value.runFor) return null;
  return <p className="fine">This Truthboard is run for {instance.value.runFor.name}. Sign in with your work email.</p>;
}

/**
 * (B1) For employers' "Who runs Truthboard?" answer: on a single-company instance run for a company, that company's
 * name; otherwise (and while loading, or if the read fails) the generic answer.
 */
export function WhoRunsAnswer() {
  const instance = usePublicQuery(api.instance.settings.instance);
  const runFor = instance.state === 'ready' ? instance.value.runFor : null;
  return <dd>{whoRunsAnswer(runFor ? runFor.name : null)}</dd>;
}

const when = (at: number) => new Date(at).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The status page's body (fulfil.js `statusPage2`): the open incident, each part, and the incident history. */
export function StatusBoard() {
  const status = usePublicQuery(api.instance.settings.status);
  const instance = usePublicQuery(api.instance.settings.instance);
  // (WS1) Maintenance, as the operator set it, wins over the incident line (fulfil.js `statusPage2`).
  const maintenance = instance.state === 'ready' && instance.value.maintenance;
  if (status.state === 'loading') return <p className="callout" role="status">Checking status…</p>;
  if (status.state === 'failed') return <p className="callout" role="status">{INCIDENT_STATUS_COPY.unavailable}</p>;
  const { incidents } = status.value;
  const open = incidents.filter((i) => i.state !== 'resolved');
  const hit = (part: string) => open.find((i) => i.part === part);
  return <>
    {maintenance ? <p className="callout warn" role="status"><strong>{INCIDENT_STATUS_COPY.maintenance}</strong> {INCIDENT_STATUS_COPY.maintenanceDetail}</p> : open.length
      ? <p className="callout warn" role="status"><strong>{open[0]!.title}</strong> {STATE_LABEL[open[0]!.state]}.</p>
      : <p className="callout ok" role="status"><strong>{INCIDENT_STATUS_COPY.noneOpen}</strong> {INCIDENT_STATUS_COPY.whoPosts}</p>}
    <ul className="status-parts">{STATUS_PARTS.map(([key, label]) => {
      const incident = hit(key);
      return <li key={key}><strong>{label}</strong>{maintenance ? <span className="badge warn">{INCIDENT_STATUS_COPY.partMaintenance}</span> : incident ? <span className="badge warn">{STATE_LABEL[incident.state]}</span> : <span className="badge ok">{INCIDENT_STATUS_COPY.partClear}</span>}</li>;
    })}</ul>
    <h2 id="history">Incident history</h2>
    {incidents.length ? <ol className="status-history">{incidents.map((i) => <li key={i.id}>
      <div><h3>{i.title} · {PART_LABEL[i.part] ?? i.part}</h3><p>{STATE_LABEL[i.state]}{i.detail ? `: ${i.detail}` : ''}</p></div>
      <time dateTime={new Date(i.postedAt).toISOString()}>{when(i.postedAt)}</time>
    </li>)}</ol> : <p>No incidents recorded.</p>}
  </>;
}
