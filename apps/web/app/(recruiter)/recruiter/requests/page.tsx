import { RecruiterRequestsPage } from '../../../../components/requests/requests';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('recruiter', 'reqs', 'Requests');

/** Q1: the Admin's request queue. An Admin page: the server-side gate gives a Recruiter the access-denied page. */
export default function RecruiterRequests() {
  return <Workspace area="recruiter" page="reqs"><RecruiterRequestsPage /></Workspace>;
}
