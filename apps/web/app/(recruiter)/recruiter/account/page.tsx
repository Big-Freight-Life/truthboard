import { AccountPage } from '../../../../components/recruiter/account-page';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('recruiter', 'racct', 'Your account');

/**
 * AC1: Your account, for Admins, Recruiters and Hiring managers. It stays open to someone the company's security policy
 * blocks, so they can see why and fix it; the Workspace gate (WS1) decides that on the server.
 */
export default function RecruiterAccountPage() {
  return <Workspace area="recruiter" page="racct"><AccountPage /></Workspace>;
}
