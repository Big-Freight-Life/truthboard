'use client';

import { useQuery } from 'convex/react';
import { api } from '../../../../convex/_generated/api';
import { WorkspaceTopBar } from '../workspace/top-bar';

export type OperatorSection = 'home' | 'companies' | 'instance' | 'ai-ratings' | 'judgment' | 'agent';

/**
 * The operator console's top bar (WS1 shell; instance.js `TB.navFor`): Home first, then Companies, which a single-company
 * instance drops (it has no company review queue), then AI ratings by state (CP1), then the Judgment model (JM1), then the Agent (AG1), then Instance. The mode comes from the public instance reader; the
 * server enforces every rule.
 */
export function OperatorHeader({ current }: { current: OperatorSection }) {
  const instance = useQuery(api.instance.settings.instance, {});
  const single = instance?.mode === 'single';
  const items = [
    { id: 'home', label: 'Home', href: '/operator' },
    ...(single ? [] : [{ id: 'companies', label: 'Companies', href: '/operator/companies' }]),
    { id: 'ai-ratings', label: 'AI ratings', href: '/operator/ai-ratings' },
    { id: 'judgment', label: 'Judgment model', href: '/operator/judgment' },
    { id: 'agent', label: 'Agent', href: '/operator/agent' },
    { id: 'instance', label: 'Instance', href: '/operator/instance' },
  ];
  return <WorkspaceTopBar area="operator" label="Operator" items={items} current={current} />;
}
