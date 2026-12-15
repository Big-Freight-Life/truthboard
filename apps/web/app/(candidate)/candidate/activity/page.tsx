import { Activity } from '../../../../components/candidate/settings';
import { workspaceMetadata } from '../../../../components/workspace/workspace';
import { CandidateGate } from '../gate';

export const generateMetadata = () => workspaceMetadata('candidate', 'activity', 'Activity');
export default function ActivityPage() { return <CandidateGate page="activity"><Activity /></CandidateGate>; }
