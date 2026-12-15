import { PublicShell, Icon, AccountAction } from './public-shell';
import { Specimen } from './specimen';
import { RunForLine, SetupLink } from '../components/public/public-instance';
export const metadata = { title: 'Truthboard · Read the work first' };

export default function Page() {
  return <PublicShell landing>
    <section className="hero">
      <div className="hero-copy">
        <h1 className="display">Read the work first.<br />Meet the person second.</h1>
        <p className="lead">Candidates share work they’ve done. Employers review the evidence against a role before they see who did it.</p>
        <div className="row"><AccountAction className="btn primary lg">I have work to show</AccountAction><AccountAction className="btn lg">I’m hiring</AccountAction>
        </div>
        <p className="fine">Product preview for the U.S. Sign-in is not yet available.</p>
      </div>
      <Specimen />
    </section>
    <section className="band two">
      <div>
        <h2>For people who build things</h2>
        <ul className="ticks">
          <li><Icon />Approve every excerpt before anyone sees it.</li>
          <li><Icon />Keep your identity masked until a recruiter chooses to reveal you.</li>
          <li><Icon />See who looked, when, and exactly what they saw.</li>
        </ul>
        <AccountAction className="link">Add your work <Icon kind="arrow" /></AccountAction>
      </div>
      <div>
        <h2>For teams that hire them</h2>
        <ul className="ticks">
          <li><Icon />Write a clear brief and see which requirements the evidence supports.</li>
          <li><Icon />Read the work itself, with its citations.</li>
          <li><Icon />Reveal a person only when you’re ready, and record your own decision.</li>
        </ul>
        <SetupLink /> <a className="link" href="/employers">Why teams use Truthboard <Icon kind="arrow" /></a>
        <RunForLine />
      </div>
    </section>
    <section className="band principles">
      <h2>We assess the evidence. People decide.</h2>
      <div className="tri">
        <div>
          <h3>No overall score</h3>
          <p>Each requirement is assessed on its own. Nothing ranks candidates, and lists are shown in a neutral order.</p>
        </div>
        <div>
          <h3>Nobody is filtered out</h3>
          <p>Evidence gaps are labelled “Not enough evidence yet”, with reasons. Every visible profile can be opened.</p>
        </div>
        <div>
          <h3>A person makes every decision</h3>
          <p>A recruiter’s decision is recorded under their name. The system never records or infers one.</p>
        </div>
      </div>
      <a className="link" href="/how-it-works">Read how assessment works <Icon kind="arrow" /></a>
    </section>
    <section className="band">
      <h2>How a profile comes together</h2>
      <ol className="flow">
        <li><span className="n" aria-hidden="true">1</span>
          <div>
            <h3>Add your work</h3>
            <p>Link a video, repository, or write-up.</p>
          </div>
        </li>
        <li><span className="n" aria-hidden="true">2</span>
          <div>
            <h3>Approve what’s shared</h3>
            <p>Review the exact excerpt, edit it, or archive it.</p>
          </div>
        </li>
        <li><span className="n" aria-hidden="true">3</span>
          <div>
            <h3>Employers read the evidence</h3>
            <p>Identity stays hidden. Each requirement includes its supporting work.</p>
          </div>
        </li>
        <li><span className="n" aria-hidden="true">4</span>
          <div>
            <h3>A reveal is deliberate</h3>
            <p>The recruiter confirms it, and you receive a notice.</p>
          </div>
        </li>
      </ol>
    </section>
    <section className="cta-band">
      <h2>Show what you’ve built.</h2><AccountAction className="btn lg light">Get started</AccountAction>
    </section>
  </PublicShell>;
}
