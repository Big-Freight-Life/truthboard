import { Agent } from '../../../../components/operator/agent';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('operator', 'agent', 'Operator · Agent');

export default function OperatorAgentPage() {
  return <Workspace area="operator" page="agent"><Agent /></Workspace>;
}
