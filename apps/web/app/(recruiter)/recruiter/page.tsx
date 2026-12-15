import { redirect } from 'next/navigation';

/** The recruiter workspace opens on Jobs (J2); Admin & team is in the top bar. */
export default function RecruiterHome() {
  redirect('/recruiter/jobs');
}
