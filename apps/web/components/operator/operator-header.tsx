'use client';

import { useQuery } from 'convex/react';
import { api } from '../../../../convex/_generated/api';

/**
 * The operator console's top bar (instance.js `TB.navFor`): a single-company instance has no company review queue, so
 * Companies leaves the menu. The mode comes from the public instance reader; the server enforces every rule.
 */
export function OperatorHeader({ current }: { current: 'companies' | 'instance' }) {
  const instance = useQuery(api.instance.settings.instance, {});
  const single = instance?.mode === 'single';
  const links = [...(single ? [] : [['companies', 'Companies', '/operator'] as const]), ['instance', 'Instance', '/operator/instance'] as const];
  return <header className="operator-header">
    <a className="operator-brand" href="/">truthboard</a>
    <span className="operator-label">Operator console</span>
    <nav className="operator-nav" aria-label="Operator">{links.map(([id, label, href]) => <a key={id} href={href} aria-current={current === id ? 'page' : undefined}>{label}</a>)}</nav>
  </header>;
}
