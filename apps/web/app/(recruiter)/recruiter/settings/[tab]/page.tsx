import { notFound } from 'next/navigation';
import { SettingsPage } from '../../../../../components/recruiter/settings-page';
import { Workspace, workspaceMetadata } from '../../../../../components/workspace/workspace';
import { isSettingsTab, settingsTabTitle } from '../../../../../lib/recruiter/settings-copy';

type Params = { params: Promise<{ tab: string }> };

export async function generateMetadata({ params }: Params) {
  const { tab } = await params;
  return workspaceMetadata('recruiter', 'rsettings', isSettingsTab(tab) ? `Settings · ${settingsTabTitle(tab)}` : 'Page not found');
}

/** E1: company settings, Admins only. The Workspace gate (WS1) shows Access denied to anyone else, from the server. */
export default async function RecruiterSettingsTabPage({ params }: Params) {
  const { tab } = await params;
  if (!isSettingsTab(tab)) notFound();
  return <Workspace area="recruiter" page="rsettings"><SettingsPage tab={tab} /></Workspace>;
}
