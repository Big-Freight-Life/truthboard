import { PublicShell } from '../public-shell';

export const metadata = { title: 'Truthboard · Privacy notice' };

export default function Page() {
  return <PublicShell>
    <article className="doc">
      <h1>Privacy notice</h1>
      <p className="fine">Draft for review</p>
      <p className="lead">This notice explains what information Truthboard uses and how you control who can see your work.</p>
      <h2>Who this is for</h2>
      <p>Truthboard is intended for the United States only. Availability depends on approval for each jurisdiction. Jobs need a U.S. location and users must be 18 or older.</p>
      <h2>What recruiters see</h2>
      <p>Recruiters see only the excerpts you approve, with your name and source links hidden. Your name, photo, and LinkedIn profile are shared only after a recruiter confirms a reveal for a specific job. You receive a notice with who revealed you and when.</p>
      <h2>What we don’t do</h2>
      <p>We don’t read your LinkedIn content, host your videos, or share raw documents without your approval of that exact version.</p>
      <h2>Your controls</h2>
      <p>Withdraw any approval, edit an excerpt (it needs approval again), block a company, export your data, or delete your account. A reveal that already happened can’t be taken back.</p>
      <h2>Deleting your account</h2>
      <p>Recruiters and product features lose access immediately and any reveal access ends. Some records may be kept in a restricted archive only where the law requires it, for as long as it requires. They’re deleted as soon as lawfully permitted.</p>
    </article>
  </PublicShell>;
}
