import { OperatorHome } from '../../../components/operator/operator-home';
import { Workspace, workspaceMetadata } from '../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('operator', 'home', 'Operator · Home');

export default function OperatorHomePage() {
  return <Workspace area="operator" page="home"><OperatorHome /></Workspace>;
}
