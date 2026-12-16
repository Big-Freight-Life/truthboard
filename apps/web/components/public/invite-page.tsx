'use client';

import { ConvexHttpClient } from 'convex/browser';
import type { FunctionReturnType } from 'convex/server';
import { useEffect, useState } from 'react';
import { api } from '../../../../convex/_generated/api';
import { Icon } from '../../app/public-shell';
import { noteInviteOpen } from '../../app/invite/[code]/actions';
import { payText } from '../../lib/invite/invite-copy';

type Page = FunctionReturnType<typeof api.invite.page.page>;
type Read = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; page: Page };

const client = () => {
  const url = process.env.NEXT_PUBLIC_CONVEX_URL;
  return url ? new ConvexHttpClient(url) : null;
};

/**
 * I1: the public invite page (prototype `invitePage`). It reads the job with no session, then asks the web server (a server action) to
 * count the visit (once per link per browser; never the employer's own preview). It shows no counts and nothing about
 * other people. Starting goes to the candidate workspace, which records the start once.
 */
export function InvitePage({ code }: { code: string }) {
  const [read, setRead] = useState<Read>({ state: 'loading' });
  useEffect(() => {
    const convex = client();
    if (!convex) { setRead({ state: 'failed' }); return; }
    let live = true;
    convex.query(api.invite.page.page, { code }).then(
      (page) => {
        if (!live) return;
        setRead({ state: 'ready', page });
        if (page.state === 'open') void noteInviteOpen(code).catch(() => undefined);
      },
      () => { if (live) setRead({ state: 'failed' }); },
    );
    return () => { live = false; };
  }, [code]);

  if (read.state === 'loading') return <section className="invite"><p className="fine" role="status">Loading the invitation…</p></section>;
  if (read.state === 'failed' || read.page.state === 'inactive') return <section className="doc">
    <p className="eyebrow">INVITATION</p>
    <h1>This invite isn’t active</h1>
    <p>The job may have closed or the link may be mistyped. Your application with the employer isn’t affected.</p>
    <p><a className="btn" href="/">About Truthboard</a></p>
  </section>;
  return <Open code={code} page={read.page} />;
}

function Open({ code, page }: { code: string; page: Extract<Page, { state: 'open' }> }) {
  const [declined, setDeclined] = useState(false);
  const co = page.company;
  const pay = payText(page.pay);
  const start = `/candidate/invite/${code}`;
  return <section className="invite">
    <div className="invite-hero">
      <p className="eyebrow">INVITATION FROM {co.toUpperCase()}</p>
      <h1>Show the work behind your application</h1>
      <p className="lead">{co} invited applicants for <strong>{page.jobTitle}</strong> ({page.place}) to share work they’ve done. They read the work first and see who you are only if they choose to.</p>
      <p className="invite-facts fine">{page.employmentType} · {page.workMode}</p>
      {pay && <p className="invite-pay"><strong>Pay range</strong> {pay}</p>}
      {page.referral && <ReferralNote code={code} company={co} canShow={page.referral.canShow} />}
      <div className="row"><a className="btn primary lg" href={start}>Show my work</a><a className="btn lg" href={start}>I already have a profile</a></div>
      <p className="fine">Taking part is optional. Your application with {co} continues either way. <button type="button" className="link" onClick={() => setDeclined(true)}>No thanks</button></p>
      <p className="fine" role="status">{declined ? `No problem. Your application with ${co} continues as usual.` : ''}</p>
    </div>
    <div className="invite-grid">
      <div className="sheet"><h2>How it works</h2><ol className="how">
        <li>Add links to work you’ve done: a repository, a walkthrough video or a write-up.</li>
        <li>Check the exact excerpts and approve the ones you want to share. Nothing is shared until you do.</li>
        <li>{co} reads your work with your name, photo and links hidden. If they choose Interested, they see who you are, and you’re told.</li>
      </ol></div>
      <div className="sheet"><h2>What they’re looking for</h2>
        <ul className="ticks plain invite-reqs">{page.requirements.map((r) => <li key={r.name}><Icon /><span><strong>{r.name}</strong>{r.evidence && <small>{r.evidence}</small>}</span></li>)}</ul>
        <p className="fine">Your evidence is assessed against each of these. There’s no overall score, and no one is rejected automatically. A person makes every decision.</p>
      </div>
      <div className="sheet"><h2>You stay in control</h2><ul className="ticks plain">
        <li><Icon /><span>Withdraw any sample at any time.</span></li>
        <li><Icon /><span>See who looked at your work and when.</span></li>
        <li><Icon /><span>Block a company from seeing you at all.</span></li>
        <li><Icon /><span>Need another way to show your skills? Reply to {co}’s email or <a href="/support">contact support</a>.</span></li>
      </ul></div>
    </div>
    <p className="callout invite-prep"><span><strong>If they’d like to talk.</strong> Expect questions about the work you shared: what you built yourself, what you decided and why, and what you’d change. There’s nothing to memorise. The questions come from your own work.</span></p>
  </section>;
}

/** "Someone at [Company] referred you" (prototype `refNotice`); the name only if the referrer opted in and you ask. */
function ReferralNote({ code, company, canShow }: { code: string; company: string; canShow: boolean }) {
  const [name, setName] = useState<string | null>(null);
  async function show() {
    const found = await client()?.query(api.invite.page.referrer, { code }).catch(() => null);
    if (found) setName(found.name);
  }
  return <div className="ref-note"><div>
    <p>{name ? <><strong>{name}</strong> at {company} referred you for this job.</> : `Someone at ${company} referred you for this job.`}</p>
    <small>{name ? 'They see totals for their link, never whether you shared.' : canShow ? 'You can see who, if you’d like. It changes nothing else.' : 'It changes nothing about how your work is read.'}</small>
  </div>{!name && canShow && <button type="button" className="btn small" onClick={() => void show()}>Show who referred me</button>}</div>;
}
