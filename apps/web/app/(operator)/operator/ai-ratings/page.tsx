import { AiRatings } from '../../../../components/operator/ai-ratings';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('operator', 'ai-ratings', 'Operator · AI ratings by state');

export default function OperatorAiRatingsPage() {
  return <Workspace area="operator" page="ai-ratings"><AiRatings /></Workspace>;
}
