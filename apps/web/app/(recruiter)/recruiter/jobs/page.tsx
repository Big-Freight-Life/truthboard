import { JobsPage } from '../../../../components/recruiter/jobs-page';
import { Workspace, workspaceMetadata } from '../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('recruiter', 'jobs', 'Jobs');

export default function RecruiterJobsPage() {
  return <Workspace area="recruiter" page="jobs"><JobsPage /></Workspace>;
}
