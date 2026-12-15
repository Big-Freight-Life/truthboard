import { Judgment } from '../../../../components/operator/judgment';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('operator', 'judgment', 'Operator · Judgment model');

export default function OperatorJudgmentPage() {
  return <Workspace area="operator" page="judgment"><Judgment /></Workspace>;
}
