import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConvexError } from 'convex/values';
import { describe, expect, it } from 'vitest';
import { assistantDefaults } from '@truthboard/core';
import * as copy from './agent-copy';
import { AGENT_ERROR_CODES, AGENT_TABS, agentErrorCode, agentErrorMessage, configOf, guardLabel, knowledgeState, modelLabel, testSummary, type AgentItem } from './agent-copy';

const MONEY = /pric|pilot|billing|invoice|subscription fee|per seat|\$\d|per 1M|tokens/i;
const BAD = /Truthboard staff|Contact Truthboard|Truthboard operator/;
const KEYISH = /paste|enter (?:the|your) key|api key:/i;

/** Every code the Agent backend and the core checks it relies on can refuse with. */
function backendCodes(): string[] {
  const root = join(__dirname, '../../../..');
  const agent = readFileSync(join(root, 'convex/authz/agent.ts'), 'utf8');
  const core = readFileSync(join(root, 'packages/core/src/agent-config.ts'), 'utf8');
  const judgment = readFileSync(join(root, 'packages/core/src/judgment-config.ts'), 'utf8');
  const fails = [...agent.matchAll(/fail\("([a-z_]+)"\)/g)].map((m) => m[1]!);
  const problems = [...core.matchAll(/problem: "([a-z_]+)"/g)].map((m) => m[1]!);
  const notes = [...judgment.matchAll(/"(note_required|note_too_long)"/g)].map((m) => m[1]!);
  return [...new Set([...fails, ...problems, ...notes, 'forbidden'])].sort();
}

describe('Agent copy', () => {
  it('lists the prototype tabs in order', () => {
    expect(AGENT_TABS.map((t) => t.label)).toEqual(['Job description', 'Criteria', 'Evidence gathering', 'Masking', 'Run history']);
    expect(copy.ASSISTANT_SECTIONS.map((s) => s.label)).toEqual(['General', 'Instructions', 'Knowledge', 'Tools', 'Guardrails', 'Model', 'Tests', 'Versions']);
  });

  it('has a message for every code the backend can refuse with', () => {
    const codes = backendCodes();
    expect(codes.length).toBeGreaterThan(20);
    for (const code of codes) expect(AGENT_ERROR_CODES, code).toContain(code);
    for (const code of codes) expect(agentErrorCode(new ConvexError(code))).toBe(code);
  });

  it('maps a code in a message, and anything else to a generic one; inherited keys are not codes', () => {
    expect(agentErrorCode(new Error('[CONVEX M(x)] Uncaught ConvexError: tests_failing'))).toBe('tests_failing');
    expect(agentErrorCode(new Error('Server Error: secret detail'))).toBe('request_failed');
    for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(agentErrorCode(new ConvexError(name)), name).toBe('request_failed');
      expect(agentErrorCode(new Error(`Uncaught Error: ${name}`)), name).toBe('request_failed');
    }
    expect(agentErrorMessage(new ConvexError('invalid_temperature'))).toBe('Temperature must be from 0 to 1, in steps of 0.1.');
  });

  it('rebuilds a configuration from the server’s items, for display and compare', () => {
    const d = assistantDefaults('gather');
    const items: AgentItem[] = [
      { kind: 'instructions', status: 'live', instructionsText: d.instructions },
      { kind: 'model', status: 'live', modelId: 'simulated', temperature: 0.2, maxLen: 300 },
      ...Object.entries(d.knowledge).map(([k, on]) => ({ kind: 'switch', status: 'live', group: 'knowledge', switchKey: k, on })),
      ...Object.entries(d.tools).map(([k, on]) => ({ kind: 'switch', status: 'live', group: 'tool', switchKey: k, on })),
      ...Object.entries(d.guards).map(([k, on]) => ({ kind: 'switch', status: 'live', group: 'guard', switchKey: k, on })),
      { kind: 'model', status: 'draft', modelId: null, temperature: 0.5, maxLen: 100 },
    ];
    expect(configOf(items, 'live')).toEqual(d);
    // A draft without its instructions item is no configuration.
    expect(configOf(items, 'draft')).toBeNull();
    expect(configOf([], 'live')).toBeNull();
  });

  it('labels the knowledge sources by what exists today, and unknown values plainly', () => {
    expect(knowledgeState('library')).toBe('Available.');
    expect(knowledgeState('trends')).toBe('Added with role trends.');
    expect(knowledgeState('style')).toBe('No document yet.');
    expect(knowledgeState('glossary')).toBe('No document yet.');
    expect(modelLabel('simulated')).toBe('Simulated (no provider connected)');
    expect(modelLabel('legacy-1')).toBe('Not on the current list');
    expect(guardLabel('identity')).toBe('Identity leak (masking)');
    expect(guardLabel(null)).toBe('A guardrail');
  });

  it('summarises a test run with the starters counted apart', () => {
    expect(testSummary({ passed: 5, total: 5, startersPassed: 3, startersTotal: 3, status: 'draft' })).toBe('On the draft: 5 of 5 tests pass (starters 3 of 3; 2 of your own).');
    expect(testSummary({ passed: 2, total: 3, startersPassed: 2, startersTotal: 3, status: 'live' })).toBe('On the live version: 2 of 3 tests pass (starters 2 of 3; 0 of your own).');
  });

  it('carries no price, no operator-specific wording and no key entry', () => {
    const text = JSON.stringify(Object.values(copy).filter((v) => typeof v !== 'function'));
    const messages = AGENT_ERROR_CODES.map((c) => agentErrorMessage(new ConvexError(c))).join(' ');
    for (const all of [text, messages]) {
      expect(all).not.toMatch(MONEY);
      expect(all).not.toMatch(BAD);
      expect(all).not.toMatch(KEYISH);
    }
  });
});
