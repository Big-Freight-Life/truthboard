import { redirect } from 'next/navigation';

/** J1: the company page is the only recruiter screen so far; review and jobs arrive with later slices. */
export default function RecruiterHome() {
  redirect('/recruiter/company');
}
