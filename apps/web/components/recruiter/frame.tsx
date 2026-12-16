'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { WorkspaceTopBar } from '../workspace/top-bar';

/** The recruiter workspace's links (WS1 shell). J2 adds Jobs; later slices add Review, Saved and Compare. */
export const RECRUITER_NAV = [
  { id: 'jobs', label: 'Jobs', href: '/recruiter/jobs' },
  { id: 'company', label: 'Admin', href: '/recruiter/company' },
] as const;

/** The recruiter workspace frame: the WS1 top bar with the recruiter pages, then the page head. */
export function RecruiterFrame({ title, lead, current, actions, children }: { title: string; lead: string; current: 'jobs' | 'company'; actions?: ReactNode; children: ReactNode }) {
  return <main className="rc-shell">
    <WorkspaceTopBar area="recruiter" label="Recruiter" items={RECRUITER_NAV} current={current} />
    <div className="rc-content"><div className="rc-head"><div><h1>{title}</h1>{lead && <p>{lead}</p>}</div>{actions && <div className="rc-row">{actions}</div>}</div>{children}</div>
  </main>;
}

/** A modal dialog: Escape and the backdrop close it, Tab stays inside, focus starts on the first field. */
export function Dialog({ title, id, onClose, children, wide = false, className = '' }: { title: string; id: string; onClose: () => void; children: ReactNode; wide?: boolean; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLElement>('input:not([disabled]),select,textarea,button:not([aria-label="Close"])')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && box.current) {
        const focusable = [...box.current.querySelectorAll<HTMLElement>('input:not([disabled]),select,textarea,button:not([disabled])')];
        const first = focusable[0], last = focusable.at(-1);
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); opener?.focus?.(); };
  }, [onClose]);
  return <div className="rc-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div ref={box} className={`rc-dialog${wide ? ' wide' : ''}${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-labelledby={id}>
      <div className="rc-dialog-head"><h2 id={id}>{title}</h2><button type="button" className="rc-btn quiet small" aria-label="Close" onClick={onClose}>×</button></div>
      {children}
    </div>
  </div>;
}
