'use client';

import { api } from '../../../../convex/_generated/api';
import { useMutation, useQuery } from 'convex/react';
import { useEffect, useRef, useState } from 'react';
import { CONSENT_COPY, CONSENT_ORDER, ONBOARDING_STEPS, RIGHTS_TEXT } from '../../lib/candidate/account-copy';
import { candidateErrorMessage } from '../../lib/candidate/errors';
import type { AccountStatus } from './candidate-frame';

type Points = Record<(typeof CONSENT_ORDER)[number], boolean>;
const NONE: Points = { age: false, score: false, reveal: false, human: false };

/**
 * Candidate onboarding (spec 5 steps 1-3), ported from the prototype: about you, how your work is used (each consent
 * point off until the candidate turns it on), and publication rights. Every rule is the server's: the step a candidate
 * resumes at, whether the consent is in force, and whether rights can be attested.
 */
export function Onboarding() {
  const status = useQuery(api.candidate.account.status, {}) as AccountStatus | undefined;
  const saveProfile = useMutation(api.candidate.account.saveProfile);
  const saveConsent = useMutation(api.candidate.account.saveConsent);
  const attestRights = useMutation(api.candidate.account.attestRights);
  const [step, setStep] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [bio, setBio] = useState('');
  const [points, setPoints] = useState<Points>(NONE);
  const [rights, setRights] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // Resume where the server says the candidate is. Saved points are shown as saved; a new candidate sees all off.
  useEffect(() => {
    if (!status || step !== null) return;
    if (status.profile) { setName(status.profile.name); setLinkedin(status.profile.linkedinUrl); setBio(status.profile.bio); }
    if (status.consent && status.consent.version === status.consentVersion) setPoints({ ...NONE, ...status.consent.points });
    setStep(!status.profile ? 0 : !status.consentInForce ? 1 : 2);
  }, [status, step]);
  useEffect(() => { heading.current?.focus(); }, [step]);

  if (!status || step === null) return <p className="candidate-loading" role="status">Loading…</p>;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(''); setBusy(true);
    try {
      if (step === 0) { await saveProfile({ name, linkedinUrl: linkedin, bio }); setStep(1); }
      else if (step === 1) {
        // Whether the consent is in force is decided by the server, from what was just saved.
        const saved = await saveConsent({ version: status!.consentVersion, points });
        if (saved.consentInForce) setStep(2);
        else setError('Turn on each point to continue. You can change these later in Settings.');
      } else {
        if (!rights) { setError('Confirm you have the right to share your work.'); return; }
        await attestRights({ confirmed: true });
      }
    } catch (cause) { setError(candidateErrorMessage(cause)); }
    finally { setBusy(false); }
  }
  const back = () => { setError(''); setStep(Math.max(0, step - 1)); };

  const stepper = <ol className="candidate-stepper" aria-label="Setup progress">{ONBOARDING_STEPS.map((label, i) => <li key={label} className={i < step ? 'done' : i === step ? 'now' : ''} aria-current={i === step ? 'step' : undefined}><span className="tick" aria-hidden="true">{i < step ? '✓' : i + 1}</span><span>{label}</span></li>)}</ol>;
  const errorLine = <div id="onb-error" className="candidate-error" role="alert">{error}</div>;
  return <main className="candidate-shell"><header className="candidate-top"><a className="candidate-brand" href="/">truthboard</a><span>Set up</span></header><div className="candidate-onb">{stepper}<form className="candidate-onb-card" onSubmit={(event) => void submit(event)} noValidate aria-describedby="onb-error">
    {step === 0 && <><h1 ref={heading} tabIndex={-1}>Tell us who you are</h1><p>Your identity stays hidden from recruiters until you approve a reveal.</p>
      <div className="candidate-field"><label htmlFor="onb-name">Your name</label><input id="onb-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required /></div>
      <div className="candidate-field"><label htmlFor="onb-linkedin">LinkedIn profile</label><input id="onb-linkedin" type="url" value={linkedin} onChange={(e) => setLinkedin(e.target.value)} placeholder="https://www.linkedin.com/in/your-name" required aria-describedby="onb-linkedin-note" /><small id="onb-linkedin-note">Your profile link is shared only after you approve a reveal.</small></div>
      <div className="candidate-field"><label htmlFor="onb-bio">Short bio <em>(optional)</em></label><textarea id="onb-bio" rows={3} maxLength={280} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="What do you build?" /></div>
      {errorLine}<div className="candidate-onb-foot"><span /><button className="candidate-btn primary" disabled={busy}>Continue</button></div></>}
    {step === 1 && <><h1 ref={heading} tabIndex={-1}>How your work is used</h1><p>Read each point and turn it on. Nothing is pre-selected, and this is separate from the terms. <span className="candidate-fine">Consent text v{status.consentVersion}</span></p>
      <ConsentSwitches points={points} onChange={setPoints} />
      {errorLine}<div className="candidate-onb-foot"><button type="button" className="candidate-btn quiet" onClick={back}>Back</button><button className="candidate-btn primary" disabled={busy}>Continue</button></div></>}
    {step === 2 && <><h1 ref={heading} tabIndex={-1}>You own what you share</h1><p>Before anything is visible, confirm this. You can withdraw any sample later.</p>
      <label className="candidate-attest"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} /><span>{RIGHTS_TEXT}</span></label>
      {errorLine}<div className="candidate-onb-foot"><button type="button" className="candidate-btn quiet" onClick={back}>Back</button><button className="candidate-btn primary" disabled={busy}>Finish setup</button></div></>}
  </form></div></main>;
}

/** The consent points as switches, each off until turned on. Shared by onboarding and Settings → Sharing. */
export function ConsentSwitches({ points, onChange }: { points: Points; onChange: (next: Points) => void }) {
  return <div className="candidate-switches">{CONSENT_ORDER.map((key) => <label className="candidate-switch" key={key}><input type="checkbox" role="switch" checked={points[key]} onChange={(e) => onChange({ ...points, [key]: e.target.checked })} /><span className="knob" aria-hidden="true" /><span><strong>{CONSENT_COPY[key]!.title}</strong><small>{CONSENT_COPY[key]!.detail}</small></span></label>)}</div>;
}
