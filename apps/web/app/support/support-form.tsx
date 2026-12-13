'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

const topics = [
  'Account or sign-in', 'My evidence or an assessment', 'Privacy, export or deletion',
  'Report evidence that exposes someone else’s private information', 'A company or recruiter', 'Something else',
];

export function SupportForm() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [error, setError] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const message = useRef<HTMLTextAreaElement>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(false);
    if ((message.current?.value.trim().length ?? 0) < 10) {
      setError(true);
      message.current?.focus();
      return;
    }
    setError(false);
    setSubmitted(true);
  }

  return <form className="sheet" onSubmit={submit}>
    <label className="field"><span>What’s it about?</span><select>{topics.map(topic => <option key={topic}>{topic}</option>)}</select></label>
    <label className="field"><span>Contact email</span><input className="input" type="email" required autoComplete="email" placeholder="you@company.com" /></label>
    <label className="field">
      <span>What happened?</span>
      <textarea ref={message} className="input" rows={5} required maxLength={3000}
        aria-invalid={error || undefined} aria-describedby={error ? 'support-hint support-error' : 'support-hint'}
        onChange={() => { setError(false); setSubmitted(false); }}
        placeholder="Include the page you were on and what you expected." />
      <small id="support-hint">Please don’t include passwords. For a privacy report, say where the information appears.</small>
    </label>
    <div id="support-error" className="error" role="alert">{error ? 'Add a little more detail so we can help.' : ''}</div>
    <div className="row end"><button className="btn primary" type="submit" disabled={!ready}>Check demo request</button></div>
    <div role="status" className="demo-status">{submitted ? 'Demo validation passed. Your message was not saved or sent.' : ''}</div>
  </form>;
}
