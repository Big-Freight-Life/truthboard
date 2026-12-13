'use client';

import { useEffect, useState } from 'react';

export function Specimen() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [open, setOpen] = useState(false);
  return <figure className={open ? 'specimen open' : 'specimen'} aria-label="Illustrative evidence profile">
    <figcaption><b>Candidate #4821</b><span>Support Automation Engineer</span></figcaption>
    <blockquote className="excerpt">I send every ticket through a small classifier first, and only the hard 12% go to the larger model. <span className="redact"><span className="sr">redacted</span></span> from the support team reviewed the failures with me each Friday.</blockquote>
    <div className="spec-meta"><span className="cov big" aria-hidden="true"><i className="on"/><i className="on"/><i/><i className="on"/><i className="on"/></span><span>4 of 5 requirements supported · 2 samples</span></div>
    <div className="spec-id">
      {open ? <strong className="who">Jordan Example</strong> : <span className="redact wide"><span className="sr">identity hidden</span></span>}
      <button className="btn small" type="button" disabled={!ready} aria-pressed={open} onClick={() => setOpen(!open)}>{open ? 'Hide demo identity' : 'Interested (demo)'}</button>
    </div>
    <p className="fine spec-note" aria-live="polite">{open ? 'Illustrative identity shown. No reveal was recorded.' : 'This demo uses an illustrative profile. The button shows how a reveal looks.'}</p>
  </figure>;
}
