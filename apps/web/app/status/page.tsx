import { PublicShell } from '../public-shell';
import { StatusBoard } from '../../components/public/public-instance';
export const metadata = { title: 'Truthboard · System status' };

/** IN1: the minimal public status page (prototype fulfil.js). PB1 adds maintenance (WS1) and the legal-page layout. */
export default function Page() {
  return <PublicShell>
    <article className="doc status">
      <h1>System status</h1>
      <p className="lead">Whether this Truthboard is working right now.</p>
      <StatusBoard />
    </article>
  </PublicShell>;
}
