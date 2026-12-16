import { InviteStart } from '../../../../../components/candidate/invite-banners';
import { Workspace, workspaceMetadata } from '../../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('candidate', 'invite', 'Invitation');

/**
 * I1: "Show my work" on an invite page (prototype `invite-start`). Behind the workspace gate, so a signed-out visitor
 * is asked to sign in first; it records the start once, then goes to the candidate's home (or onboarding, for a new
 * account), where the invite banner offers sharing.
 */
export default async function InviteStartPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <Workspace area="candidate" page="invite"><InviteStart code={code} /></Workspace>;
}
