import { CheckEmailPage } from '../../components/workspace/system-pages';

export const metadata = { title: 'Truthboard · Check your email' };

/** WS1: the generic "check your email" page for an emailed confirmation link. Sending it is F1 and NT1's. */
export default function CheckEmail() {
  return <CheckEmailPage />;
}
