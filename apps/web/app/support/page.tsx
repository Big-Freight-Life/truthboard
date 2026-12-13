import { PublicShell } from '../public-shell';
import { SupportForm } from './support-form';
export const metadata = { title: 'Truthboard · Help and support' };

export default function Page() {
  return <PublicShell>
    <article className="doc support">
      <h1>Help and support</h1>
      <p className="lead">Find answers below or try the contact form. This demo checks the form locally. It does not save or send messages.</p>
      <div className="faq">
        <details>
          <summary>Who can see my evidence?</summary>
          <p>Recruiters at approved companies can see only the excerpts you approve for sharing. Your identity stays hidden until a recruiter reveals you for a specific job.</p>
        </details>
        <details>
          <summary>What happens when a recruiter reveals me?</summary>
          <p>The recruiter sees your name and profile link for that job. We record who revealed you and when, and send you a notice. You can block a company from Settings → Companies.</p>
        </details>
        <details>
          <summary>How is my work assessed?</summary>
          <p>Each requirement of a job gets its own 0 to 4 rating with a confidence level and the quote behind it. There is no overall score and nobody is ranked. <a href="/how-it-works">Read how assessment works</a>.</p>
        </details>
        <details>
          <summary>I think an assessment is wrong.</summary>
          <p>Open Preview → My scores and request a review on the requirement. You can also request a correction or accommodation from Settings → Your data.</p>
        </details>
        <details>
          <summary>How do I delete my account?</summary>
          <p>Go to Settings → Your data → Delete account. Deleting your account ends recruiter access to your evidence and revokes active reveals.</p>
        </details>
        <details>
          <summary>I’m a recruiter and can’t see candidates.</summary>
          <p>Candidate evidence is available after your company is approved and the job is published and open. Check Admin for your company status and job settings.</p>
        </details>
        <details>
          <summary>Someone’s private information is in a work sample.</summary>
          <p>Contact support and choose “Report evidence that exposes someone else’s private information.” Our review team will assess the report and take appropriate action.</p>
        </details>
      </div>
      <h2 id="contact">Contact us</h2><SupportForm />
    </article>
  </PublicShell>;
}
