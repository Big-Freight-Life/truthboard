'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { WORKSPACE_HOME, WORKSPACE_LABEL, deskNote, splitNav, type NavItem, type WorkspaceArea } from '../../lib/workspace/system-copy';
import { AccountAction } from '../../app/public-shell';
import { WsIcon } from './icon';
import { useWorkspaceAccount } from './workspace-account';
import './workspace.css';

/** Closes an open menu on a click outside it or on Escape, returning focus to its button. */
function useDismiss(open: boolean, close: () => void, root: React.RefObject<HTMLElement | null>, focusBack?: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { close(); focusBack?.current?.focus(); } };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open, close, root, focusBack]);
}

/** The overflow links (prototype `navLinks`): a More menu that closes on an outside click and on Escape. */
function MoreMenu({ items, current }: { items: NavItem[]; current?: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  useDismiss(open, () => setOpen(false), root, summary);
  const active = items.find((i) => i.id === current);
  return <details className="nav-more" ref={root} open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>
    <summary ref={summary} className={active ? 'active' : undefined} aria-current={active ? 'page' : undefined}>{active ? active.label : 'More'}<WsIcon name="chevron" /></summary>
    <div className="menu" role="menu">{items.map((i) => <a key={i.id} role="menuitem" className={`menu-link${i.id === current ? ' active' : ''}`} href={i.href} aria-current={i.id === current ? 'page' : undefined}>{i.label}</a>)}</div>
  </details>;
}

/** The account menu (prototype `menuHtml`): who is signed in, help, and Sign out. */
export function AccountMenu({ extra }: { extra?: ReactNode }) {
  const ctx = useWorkspaceAccount();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useDismiss(open, () => setOpen(false), root, button);
  const label = ctx ? WORKSPACE_LABEL[ctx.area] : 'Account';
  const as = ctx?.account?.as ?? null;
  return <div className="menu-wrap" ref={root}>
    <button ref={button} type="button" className="avatar" aria-haspopup="menu" aria-expanded={open} aria-label="Account menu" onClick={() => setOpen((v) => !v)}>{label.slice(0, 1)}</button>
    {open && <div className="menu" role="menu">
      <div className="menu-head"><strong>{label} workspace</strong>{as && <span>Signed in as {as === 'admin' ? 'an Admin' : as}</span>}</div>
      {extra}
      {(ctx?.area === 'recruiter' || ctx?.area === 'manager') && <a role="menuitem" href="/recruiter/account">Your account</a>}
      <a role="menuitem" href="/how-it-works">How assessment works</a>
      <a role="menuitem" href="/support">Help and support</a>
      <hr />
      {/* TODO(F1): signs out through the identity provider once sign-in opens. */}
      <AccountAction className="menu-preview">Sign out</AccountAction>
    </div>}
  </div>;
}

/** The workspace switcher, shown only to an account that can open two or more workspaces (none can yet). */
function Switcher() {
  const ctx = useWorkspaceAccount();
  const workspaces = ctx?.account?.workspaces ?? [];
  if (workspaces.length < 2) return null;
  return <div className="seg" role="group" aria-label="Switch workspace">{workspaces.map((w) => {
    const href = WORKSPACE_HOME[w];
    return href ? <a key={w} href={href} className={w === ctx?.area ? 'active' : undefined} aria-current={w === ctx?.area ? 'page' : undefined}>{WORKSPACE_LABEL[w]}</a> : null;
  })}</div>;
}

/** The note a narrow window shows instead of an employer or operator workspace (prototype `deskNote`). */
export function DeskOnlyNote({ area }: { area: WorkspaceArea }) {
  const text = deskNote(area);
  if (!text) return null;
  return <section className="desk-only" role="note"><span className="mark"><WsIcon name="check" /></span><h1>Open Truthboard on a computer</h1><p>{text}</p><p className="fine">A mobile app is planned.</p></section>;
}

/**
 * WS1: the signed-in top bar for the employer and operator workspaces (prototype app.js `shell`). It never wraps: past
 * six links the rest go under More. Links only: what a page shows is decided on the server.
 */
export function WorkspaceTopBar({ area, label, items, current }: { area: WorkspaceArea; label: string; items: readonly NavItem[]; current?: string }) {
  const { shown, more } = splitNav(items);
  return <>
    <DeskOnlyNote area={area} />
    <header className="top">
      <a className="brand" href="/" aria-label="Truthboard home"><span className="mark"><WsIcon name="check" /></span>truthboard</a>
      <nav className="nav" aria-label={label}>
        {shown.map((i) => <a key={i.id} href={i.href} className={i.id === current ? 'active' : undefined} aria-current={i.id === current ? 'page' : undefined}>{i.label}</a>)}
        {more.length > 0 && <MoreMenu items={more} current={current} />}
      </nav>
      <div className="top-right"><Switcher /><AccountMenu /></div>
    </header>
  </>;
}
