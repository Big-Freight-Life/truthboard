'use client';

import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../../../convex/_generated/api';
import { bannerCopy, inviteErrorMessage } from '../../lib/invite/invite-copy';

type OwnInvite = FunctionReturnType<typeof api.candidate.invites.list>[number];

/** Records the start from an invite page once, then goes home; the account gate there sends a new account to onboarding. */
export function InviteStart({ code }: { code: string }) {
  const start = useMutation(api.candidate.invites.start);
  const router = useRouter();
  const ran = useRef(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    start({ code }).then(() => router.replace('/candidate'), (cause) => setError(inviteErrorMessage(cause)));
  }, [code, start, router]);
  return <main className="candidate-shell"><div className="candidate-gate">
    <h1>{error ? 'This invite isn’t active' : 'Opening your invitation…'}</h1>
    <p role={error ? 'alert' : 'status'}>{error || 'One moment.'}</p>
    {error && <p><a className="candidate-btn" href="/candidate">Go to my evidence</a></p>}
  </div></main>;
}

/**
 * The candidate's invites (prototype `inviteBanner`): share approved work with an invited job, or stop sharing. Taking
 * part is optional, and whether sharing is possible comes from the server. Nothing here says which link was used.
 */
export function InviteBanners() {
  const invites = useQuery(api.candidate.invites.list, {});
  if (!invites?.length) return null;
  return <>{invites.map((invite) => <InviteBanner key={invite.id} invite={invite} />)}</>;
}

function InviteBanner({ invite }: { invite: OwnInvite }) {
  const share = useMutation(api.candidate.invites.share);
  const showReferrer = useMutation(api.candidate.invites.showReferrer);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const copy = bannerCopy(invite);
  const tone = !invite.open ? ' closed' : invite.shared ? ' ok' : '';
  async function setSharing(on: boolean) {
    setBusy(true); setError('');
    try {
      await share({ inviteId: invite.id, share: on });
      setNote(on ? `Shared with ${invite.company}. You can stop sharing at any time.` : 'Stopped sharing with this job.');
    } catch (cause) { setError(inviteErrorMessage(cause)); } finally { setBusy(false); }
  }
  const ref = invite.referral;
  return <div className={`candidate-invite${tone}`} data-invite={invite.open ? (invite.shared ? 'shared' : 'open') : 'closed'}>
    <div>
      <strong>{copy.title}</strong>
      <span>{copy.text}</span>
      {ref && invite.open && <span className="candidate-invite-ref">{ref.name
        ? `${ref.name} at ${invite.company} referred you for this job. They see totals for their link, never whether you shared.`
        : `Someone at ${invite.company} referred you for this job.`}
        {!ref.name && ref.canShow && <> <button type="button" className="candidate-link" onClick={() => void showReferrer({ inviteId: invite.id, show: true }).catch((cause) => setError(inviteErrorMessage(cause)))}>Show who referred me</button></>}</span>}
      <span className="candidate-sr" role="status">{note}</span>
      {error && <span className="candidate-invite-error" role="alert">{error}</span>}
    </div>
    {invite.open && (invite.shared
      ? <button type="button" className="candidate-btn quiet" disabled={busy} onClick={() => void setSharing(false)}>Stop sharing</button>
      : <button type="button" className="candidate-btn primary" disabled={busy || invite.shareProblem !== null} onClick={() => void setSharing(true)}>Share with this job</button>)}
  </div>;
}
