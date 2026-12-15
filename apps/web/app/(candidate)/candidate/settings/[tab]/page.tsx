import { notFound } from 'next/navigation';
import { Settings } from '../../../../../components/candidate/settings';
import { workspaceMetadata } from '../../../../../components/workspace/workspace';
import { isSettingsTab } from '../../../../../lib/candidate/account-copy';
import { CandidateGate } from '../../gate';

export const generateMetadata = () => workspaceMetadata('candidate', 'settings', 'Settings');

export default async function SettingsPage({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  if (!isSettingsTab(tab)) notFound();
  return <CandidateGate page="settings"><Settings tab={tab} /></CandidateGate>;
}
