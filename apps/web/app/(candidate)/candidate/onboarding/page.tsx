import { Onboarding } from '../../../../components/candidate/onboarding';
import { workspaceMetadata } from '../../../../components/workspace/workspace';
import { CandidateGate } from '../gate';

export const generateMetadata = () => workspaceMetadata('candidate', 'onboarding', 'Set up');
export default function OnboardingPage() { return <CandidateGate page="onboarding"><Onboarding /></CandidateGate>; }
