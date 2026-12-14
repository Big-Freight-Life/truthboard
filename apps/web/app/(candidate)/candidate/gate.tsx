import type { ReactNode } from 'react';
import { CandidateAccountGate } from '../../../components/candidate/candidate-frame';
import { Workspace } from '../../../components/workspace/workspace';

/** WS1: a candidate page behind the server-side gate, then the candidate's onboarding routing. */
export function CandidateGate({ page, children }: { page: string; children: ReactNode }) {
  return <Workspace area="candidate" page={page}><CandidateAccountGate>{children}</CandidateAccountGate></Workspace>;
}
