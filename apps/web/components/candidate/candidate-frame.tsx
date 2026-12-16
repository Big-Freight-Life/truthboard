'use client';

import { api } from '../../../../convex/_generated/api';
import { useQuery } from 'convex/react';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { AccountMenu } from '../workspace/top-bar';
import { InviteBanners } from './invite-banners';

export type AccountStatus = {
  profile: { name: string; linkedinUrl: string; bio: string } | null;
  consent: { version: string; acceptedAt: number; points: Record<string, boolean> } | null;
  consentVersion: string;
  consentInForce: boolean;
  rightsAttestedAt: number | null;
  onboarded: boolean;
  visibleToEmployers: boolean;
};

const ONBOARDING = '/candidate/onboarding';

/**
 * Sends a candidate who has not finished onboarding to it, and an onboarded one away from it. The decision is the
 * server's (`account.status`); this only routes. Nothing is shown until the status is known, so no page flashes.
 */
export function CandidateAccountGate({ children }: { children: ReactNode }) {
  const status = useQuery(api.candidate.account.status, {}) as AccountStatus | undefined;
  const pathname = usePathname();
  const router = useRouter();
  const onOnboarding = pathname === ONBOARDING;
  const wrongPlace = status !== undefined && status.onboarded === onOnboarding;
  useEffect(() => {
    if (wrongPlace) router.replace(status!.onboarded ? '/candidate' : ONBOARDING);
  }, [wrongPlace, status, router]);
  if (status === undefined || wrongPlace) return <main className="candidate-shell"><p className="candidate-loading" role="status">Loading your account…</p></main>;
  return <>{children}</>;
}

/** Shown on every candidate page while employers can't see the candidate: why, and where to fix it. */
export function VisibilityNotice() {
  const status = useQuery(api.candidate.account.status, {}) as AccountStatus | undefined;
  if (!status || !status.onboarded || status.visibleToEmployers) return null;
  const outdated = status.consent !== null && status.consent.version !== status.consentVersion;
  return <div className="candidate-hidden-note" role="status"><div><strong>Recruiters can’t see your profile right now</strong><span>{outdated ? `The consent text changed to version ${status.consentVersion}. Review it and turn on each point to be visible again.` : 'Turn on each point in Sharing to be visible to recruiters again.'}</span></div><a className="candidate-btn" href="/candidate/settings/sharing">Review sharing</a></div>;
}

type Section = 'evidence' | 'activity' | 'settings';

/** The candidate top bar for the account pages, matching the evidence workspace's. */
export function CandidateTopBar({ current }: { current: Section }) {
  const link = (section: Section, href: string, label: string) => <a href={href} aria-current={current === section ? 'page' : undefined}>{label}</a>;
  return <header className="candidate-top"><a className="candidate-brand" href="/">truthboard</a><nav aria-label="Candidate navigation">{link('evidence', '/candidate', 'My evidence')}{link('activity', '/candidate/activity', 'Activity')}</nav><AccountMenu extra={<a role="menuitem" href="/candidate/settings/profile">Settings</a>} /></header>;
}

export function CandidatePage({ current, title, lead, children }: { current: Section; title: string; lead: string; children: ReactNode }) {
  return <main className="candidate-shell"><CandidateTopBar current={current} /><div className="candidate-content"><VisibilityNotice /><InviteBanners /><div className="candidate-head"><div><h1>{title}</h1><p>{lead}</p></div></div>{children}</div></main>;
}
