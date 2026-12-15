import { JobEditor } from '../../../../../components/recruiter/job-editor';
import { Workspace, workspaceMetadata } from '../../../../../components/workspace/workspace';

export const generateMetadata = () => workspaceMetadata('recruiter', 'job', 'Job');

export default async function RecruiterJobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  return <Workspace area="recruiter" page="job"><JobEditor jobId={jobId} /></Workspace>;
}
