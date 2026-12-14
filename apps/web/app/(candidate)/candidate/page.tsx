import { CandidateWorkspace } from '../../../components/candidate/candidate-workspace';
import { workspaceMetadata } from '../../../components/workspace/workspace';
import { CandidateGate } from './gate';

export const generateMetadata = () => workspaceMetadata('candidate', 'evidence', 'My evidence');
export default function CandidatePage() { return <CandidateGate page="evidence"><CandidateWorkspace /></CandidateGate>; }
