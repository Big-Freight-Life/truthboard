import { ManagerRequestsPage } from '../../../../components/requests/requests';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('manager', 'mreqs', 'Requests');

export default function ManagerRequests() {
  return <Workspace area="manager" page="mreqs"><ManagerRequestsPage /></Workspace>;
}
