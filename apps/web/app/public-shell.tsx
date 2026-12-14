import type { ReactNode } from 'react';

export function Icon({ kind = 'check' }: { kind?: 'check' | 'arrow' }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={kind === 'check' ? 'm5 12 4 4L19 6' : 'M4 12h15m-6-6 6 6-6 6'} />
  </svg>;
}

function Brand() {
  return <a className="brand" href="/" aria-label="Truthboard home"><span className="mark"><Icon /></span>truthboard</a>;
}

export function AccountAction({ children, className }: { children: ReactNode; className: string }) {
  return <span className={`${className} account-preview`} title="Available when sign-in opens">{children}</span>;
}

export function PublicShell({ children, landing = false }: { children: ReactNode; landing?: boolean }) {
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="pub-top">
      <Brand />
      <nav className="pub-nav" aria-label="Site"><a href="/how-it-works">How assessment works</a><a href="/privacy">Privacy</a><a href="/support">Support</a></nav>
      <div className="pub-cta"><AccountAction className="btn ghost">Sign in</AccountAction><AccountAction className="btn primary">Get started</AccountAction></div>
    </header>
    <main className={landing ? 'pub landing' : 'pub docpage'} id="main" tabIndex={-1}>{children}</main>
    <footer className="pub-foot">
      <div><Brand /><p>Evidence first. People decide. Designed for the United States.</p></div>
      <nav aria-label="Footer"><a href="/how-it-works">How assessment works</a><a href="/privacy">Privacy notice</a><a href="/terms">Terms</a><a href="/support">Support</a><a href="/status">Status</a><AccountAction className="footer-link">Sign in</AccountAction></nav>
    </footer>
  </>;
}
