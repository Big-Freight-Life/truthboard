import { PublicShell } from './public-shell';

export const metadata = { title: 'Truthboard · Page not found' };

export default function Page() {
  return <PublicShell>
    <article className="doc center">
      <h1>That page doesn’t exist.</h1>
      <p className="lead">The link may be old or mistyped.</p>
      <div className="row centered"><a className="btn primary" href="/">Go home</a>
      </div>
    </article>
  </PublicShell>;
}
