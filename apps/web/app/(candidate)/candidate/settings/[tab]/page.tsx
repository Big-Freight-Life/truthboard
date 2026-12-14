import { notFound } from 'next/navigation';
import { Settings } from '../../../../../components/candidate/settings';
import { isSettingsTab } from '../../../../../lib/candidate/account-copy';

export const metadata = { title: 'Truthboard · Settings' };

export default async function SettingsPage({ params }: { params: Promise<{ tab: string }> }) {
  const { tab } = await params;
  if (!isSettingsTab(tab)) notFound();
  return <Settings tab={tab} />;
}
