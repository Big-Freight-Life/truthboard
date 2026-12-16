import { PublicShell } from '../../public-shell';
import { InvitePage } from '../../../components/public/invite-page';

export const metadata = { title: 'Truthboard · Invitation', robots: { index: false, follow: false } };

/**
 * I1: the invite page an employer sends its applicants (prototype invite.js `invitePage`). Public: no session needed.
 * Every tagged source and referral link opens this same page for the same job; an unknown code, a closed or draft job,
 * or a company that isn't approved shows "This invite isn’t active" and nothing else.
 */
export default async function InviteRoute({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <PublicShell landing><InvitePage code={code} /></PublicShell>;
}
