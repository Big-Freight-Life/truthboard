import { InstanceSettings } from '../../../../components/operator/instance-settings';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('operator', 'instance', 'Operator · Instance');

export default function OperatorInstancePage() {
  return <Workspace area="operator" page="instance"><InstanceSettings /></Workspace>;
}
