import { redirect } from 'next/navigation';

/** Settings opens on Roles and permissions (prototype settings.js `rsetTab`). */
export default function RecruiterSettingsPage() {
  redirect('/recruiter/settings/roles');
}
