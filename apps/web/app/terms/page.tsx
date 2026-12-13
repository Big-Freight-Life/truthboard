import { PublicShell } from '../public-shell';

export const metadata = { title: 'Truthboard · Terms of service' };

export default function Page() {
  return <PublicShell>
    <article className="doc">
      <h1>Terms of service</h1>
      <p className="fine">Draft for review</p>
      <p className="lead">These terms explain the responsibilities of candidates and employers using Truthboard.</p>
      <h2>Who can use Truthboard</h2>
      <p>Truthboard is intended for the United States only. Availability depends on approval for each jurisdiction. You must be 18 or older. Jobs must have a U.S. location.</p>
      <h2>Your work and your rights</h2>
      <p>Share only work you have the right to share. Do not include employer secrets, client data, or other people’s personal information.</p>
      <h2>How assessments are used</h2>
      <p>Assessments summarize evidence against job requirements. They do not judge a person or make a hiring decision. Recruiters make every hiring decision.</p>
      <h2>Using the service</h2>
      <p>Do not scrape, resell, or use candidate evidence outside the job evaluation for which it was shared. Reveals have a daily cap and are recorded.</p>
      <h2>Employers</h2>
      <p>Companies must verify their domain and pass company review before accessing candidate evidence. Recruiter access is tied to active jobs.</p>
      <h2>Consent is separate</h2>
      <p>How your work is used, who can see it and when you’re revealed are explained and asked for separately, and aren’t part of these terms.</p>
      <h2>Ending your account</h2>
      <p>Go to Settings → Your data to export your information or delete your account. Deletion ends recruiter access and any active reveals. Records may be retained where the law requires.</p>
      <p className="fine">See also the <a href="/privacy">privacy notice</a> and <a href="/how-it-works">how assessment works</a>.</p>
    </article>
  </PublicShell>;
}
