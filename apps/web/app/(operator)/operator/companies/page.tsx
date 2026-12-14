import { OperatorConsole } from '../../../../components/operator/operator-console';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('operator', 'companies', 'Operator · Companies');

export default function OperatorCompaniesPage() {
  return <Workspace area="operator" page="companies"><OperatorConsole /></Workspace>;
}
