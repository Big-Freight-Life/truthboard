import { Icon, PublicShell } from '../public-shell';
import { EmployerSetupCta, RunForLine, WhoRunsAnswer } from '../../components/public/public-instance';

export const metadata = { title: 'Truthboard · For employers' };

/**
 * B1: For employers (prototype employers.js), a product overview for teams that hire. Truthboard is free, open-source
 * software (spec 2b): no pricing, plans, billing or pilot here or anywhere, and nothing changes what anyone sees. The
 * call to action is the full company setup; on a single-company instance run for a company, signing in instead, with
 * IN1's "This Truthboard is run for [Company]" line under it and that company named in "Who runs Truthboard?".
 * TODO(PB1): link "Apache License 2.0", "Run your own copy" and the self-hosting guide once the License and
 * Self-hosting pages exist; link "bias audit" once a slice builds that page. Until then they are plain text.
 */
const STEPS: readonly [string, string][] = [
  ['Invite your applicants with one link', 'Paste one link into your ATS auto-reply. Applicants choose what work to share. Taking part is optional, and their application continues either way.'],
  ['Read their work against your job', 'Each requirement shows the excerpts that support it, a 0–4 rating of that evidence and how confident the rating is. There’s no overall score.'],
  ['Reveal only who you want to talk to', 'Names stay hidden until you choose Interested. Each reveal is logged, and the person is told who looked.'],
];

export default function EmployersPage() {
  return <PublicShell landing current="employers">
    <section className="sales">
      <div className="sales-hero">
        <p className="eyebrow">FOR EMPLOYERS</p>
        <h1>Every resume says AI now. Read the work instead.</h1>
        <p className="lead">Truthboard asks your applicants to show work they’ve done, then lays it against your job’s requirements. You read the evidence first and meet the people you choose.</p>
        <div className="row"><EmployerSetupCta className="btn primary lg" /><a className="btn lg" href="/how-it-works">How assessment works</a></div>
        <RunForLine />
        <p className="fine">Truthboard is free, open-source software under the Apache License 2.0. Available in the United States.</p>
      </div>
      <div className="band">
        <h2>The resume stopped telling you much</h2>
        <div className="tri">
          <div><h3>Everyone lists the same tools</h3><p>“Built with AI” is on every resume, so it no longer separates anyone.</p></div>
          <div><h3>Keyword screens reward wording</h3><p>They pick up the best-written resume, not the best work.</p></div>
          <div><h3>Interviews end up screening</h3><p>The first interview becomes the place you find out, and much of that time is spent on people you’d have passed on with more to go on.</p></div>
        </div>
      </div>
      <div className="band">
        <h2 id="how-heading">How it works</h2>
        <ol className="sales-steps" aria-labelledby="how-heading">{STEPS.map(([title, detail], i) => <li key={title}><span className="n" aria-hidden="true">{i + 1}</span><div><h3>{title}</h3><p>{detail}</p></div></li>)}</ol>
      </div>
      <div className="band payoff">
        <div>
          <h2>Fewer first interviews that go nowhere</h2>
          <p className="lead">When you’ve read someone’s work before the first call, that call can start further along.</p>
          <p className="fine">Measure it on your own jobs in Results: time to first reveal, profiles read, reveals and decisions recorded.</p>
        </div>
        <figure className="sheet payoff-card">
          <figcaption><strong>An illustrative example</strong><span className="badge warn">Not a measured result</span></figcaption>
          <table className="payoff-t">
            <thead><tr><th scope="col"><span className="sr-only">Step</span></th><th scope="col">Resume screen</th><th scope="col">With Truthboard</th></tr></thead>
            <tbody>
              <tr><th scope="row">Applicants</th><td>40</td><td>40 invited</td></tr>
              <tr><th scope="row">Shared work</th><td>–</td><td>18</td></tr>
              <tr><th scope="row">First interviews</th><td>12</td><td>6 reveals, 6 calls</td></tr>
              <tr><th scope="row">Interviewer time</th><td>About 12 hours</td><td>About 6 hours</td></tr>
            </tbody>
          </table>
          <p className="fine">Made-up numbers to show the idea, not a promise. Your results depend on your jobs and applicants.</p>
        </figure>
      </div>
      <div className="band principles">
        <h2>Fair by design, and easy to explain</h2>
        <div className="tri">
          <div><h3>No ranking</h3><p>Candidates appear in a neutral order. There’s no overall score to sort by, and nothing changes who you see.</p></div>
          <div><h3>No automatic rejection</h3><p>Every visible profile can be opened. Thin evidence is labelled thin, with reasons. A person makes every decision.</p></div>
          <div><h3>Every reveal logged</h3><p>Who revealed whom, for which job, when, and the evidence they saw. Your team’s decisions are recorded under their names.</p></div>
        </div>
        <p className="fine">Built to support your own audit and notice work. It isn’t legal advice: ask your counsel what applies to your hiring.</p>
        <a className="link" href="/how-it-works">Read how assessment works <Icon kind="arrow" /></a>
      </div>
      <div className="band">
        <h2>Questions</h2>
        <dl className="faq">
          <dt>Who runs Truthboard?</dt>
          <WhoRunsAnswer />
          <dt>Are reveals limited?</dt>
          <dd>Only by a high daily safety limit that stops scraping and mass reveals. Normal hiring never comes near it. Hiding names is a privacy default, so you reveal whoever you want to meet.</dd>
          <dt>How are the AI ratings checked?</dt>
          <dd>By an independent bias audit. Candidates can also ask to be considered without AI ratings.</dd>
          <dt>Do candidates pay?</dt>
          <dd>No. Candidates never pay to add their work, to be read, or to be revealed. They choose what to share and can withdraw it at any time.</dd>
        </dl>
      </div>
      <section className="cta-band"><h2>Try it on one open job.</h2><div className="row"><EmployerSetupCta className="btn lg light" /></div></section>
    </section>
  </PublicShell>;
}
