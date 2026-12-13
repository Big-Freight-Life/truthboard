import { PublicShell, Icon } from '../public-shell';

export const metadata = { title: 'Truthboard · How assessment works' };

export default function Page() {
  return <PublicShell>
    <article className="doc">
      <h1>How assessment works</h1>
      <p className="lead">Truthboard rates how strong a candidate’s approved evidence is for each requirement of a job. It doesn’t rate the person.</p>
      <h2>What gets assessed</h2>
      <p>Only excerpts the candidate approved. Each requirement gets its own 0 to 4 rating, a confidence level, and the quote and citation behind it. Weights show how much a requirement matters to the job. They never produce an overall number.</p>
      <table className="scale"><caption className="sr">Rating scale</caption>
        <tbody>
          <tr>
            <th scope="row"><span className="pips" aria-hidden="true"><i /><i /><i /><i /></span> 0 · No evidence</th>
            <td>Nothing approved speaks to the requirement. Shown as a gap, never as a low score.</td>
          </tr>
          <tr>
            <th scope="row"><span className="pips" aria-hidden="true"><i className="on" /><i /><i /><i /></span> 1 · Claimed</th>
            <td>Mentioned, with little detail.</td>
          </tr>
          <tr>
            <th scope="row"><span className="pips" aria-hidden="true"><i className="on" /><i className="on" /><i /><i /></span> 2 · One example</th>
            <td>One specific, checkable instance.</td>
          </tr>
          <tr>
            <th scope="row"><span className="pips" aria-hidden="true"><i className="on" /><i className="on" /><i className="on" /><i /></span> 3 · Several examples</th>
            <td>Multiple specific, checkable instances.</td>
          </tr>
          <tr>
            <th scope="row"><span className="pips" aria-hidden="true"><i className="on" /><i className="on" /><i className="on" /><i className="on" /></span> 4 · Sustained</th>
            <td>Sustained and checkable, with outcomes and checks on AI output.</td>
          </tr>
        </tbody>
      </table>
      <h2>What it never does</h2>
      <ul className="ticks">
        <li><Icon />Show a combined score to anyone.</li>
        <li><Icon />Order candidates by score. Lists are in a neutral order that doesn’t depend on any attribute of the person.</li>
        <li><Icon />Hide or reject anyone. Evidence gaps are labelled “Not enough evidence yet”, with reasons, and every visible profile can be opened.</li>
        <li><Icon />Record or infer a hiring decision. A recruiter decides, and the record carries their name and the time.</li>
      </ul>
      <h2>Your rights as a candidate</h2>
      <ul className="ticks">
        <li><Icon />Approve every excerpt before it’s shared, and withdraw it at any time.</li>
        <li><Icon />Ask a person to review or correct any assessment.</li>
        <li><Icon />Ask for an accommodation.</li>
        <li><Icon />Block a company, export your data, or delete your account.</li>
      </ul>
      <p className="callout">Assessment explains what the approved work supports and where there is not enough evidence yet. A person makes every hiring decision.</p>
    </article>
  </PublicShell>;
}
