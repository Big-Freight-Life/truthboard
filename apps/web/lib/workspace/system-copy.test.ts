import { describe, expect, it } from 'vitest';
import { GETTING_STARTED, NAV_MAX, QUEUE, SYSTEM_TITLE, ageLabel, deniedHow, deskNote, homeLead, openCountText, pageName, signedInAs, splitNav } from './system-copy';

// WS1: the shell's and system pages' words, ported from prototype system.js and app.js.
describe('system pages', () => {
  it('titles each page as the prototype does', () => {
    expect(SYSTEM_TITLE).toMatchObject({ 'access-denied': 'Access denied', 'session-expired': 'Session expired', 'account-suspended': 'Account suspended', maintenance: 'Maintenance', 'check-email': 'Check your email' });
  });

  it('names the denied page, the role and the account', () => {
    expect(pageName('recruiter', 'company')).toBe('Admin');
    expect(pageName('recruiter', 'rsettings')).toBe('Company settings');
    expect(pageName('operator', 'instance')).toBe('The Truthboard admin console');
    expect(pageName('candidate', 'unknown')).toBe('This page');
    expect(signedInAs('hiring manager')).toBe('You’re signed in as a hiring manager.');
    expect(signedInAs('admin')).toBe('You’re signed in as an admin.');
    expect(signedInAs('operator')).toBe('You’re signed in as an operator.');
    expect(signedInAs(null)).toBe('You haven’t chosen how you’ll use Truthboard yet.');
    expect(deniedHow('Operator')).toBe('This area is only for the team that runs this Truthboard.');
    expect(deniedHow('Admin')).toMatch(/Admin → Team/);
  });

  it('uses operator-neutral wording, with no pricing, pilot or billing text', () => {
    const all = [...Object.values(SYSTEM_TITLE), deniedHow('Operator'), deniedHow('Admin'), deskNote('operator')!, deskNote('recruiter')!].join(' ');
    expect(all).not.toMatch(/pric|pilot|billing|invoice|plan\b|Anthropic|Big Freight/i);
  });
});

describe('the top bar', () => {
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, label: `Page ${i}`, href: `/p${i}` }));
  it('shows up to six links, and past that five plus More (prototype NAV_MAX)', () => {
    expect(NAV_MAX).toBe(6);
    expect(splitNav(items(6))).toEqual({ shown: items(6), more: [] });
    const split = splitNav(items(8));
    expect(split.shown.map((i) => i.id)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4']);
    expect(split.more.map((i) => i.id)).toEqual(['p5', 'p6', 'p7']);
  });

  it('shows the desktop-only note for employer and operator workspaces, never for candidates', () => {
    expect(deskNote('candidate')).toBeNull();
    expect(deskNote('operator')).toMatch(/^The operator workspace is made for a larger screen/);
    expect(deskNote('recruiter')).toMatch(/^The recruiter workspace/);
    expect(deskNote('manager')).toMatch(/^The hiring manager workspace/);
  });
});

describe('operator Home and Getting started', () => {
  it('labels counts and ages as the prototype does', () => {
    expect(homeLead(0, 1)).toBe('0 items open across 1 queue.');
    expect(homeLead(1, 2)).toBe('1 item open across 2 queues.');
    // A count that stopped at the server's read cap shows with a "+".
    expect(openCountText(1000, true)).toBe('1000+');
    expect(openCountText(1000, false)).toBe('1000');
    expect(openCountText(0, false)).toBe('0');
    // The cap is on rows read, not open items: a small count can still be capped.
    expect(openCountText(12, true)).toBe('12+');
    expect(homeLead(1000, 1, true)).toBe('1000+ items open across 1 queue.');
    expect(homeLead(1, 1, true)).toBe('1+ items open across 1 queue.');
    expect(ageLabel(null)).toBe('Nothing waiting');
    expect(ageLabel(0)).toBe('Oldest Today');
    expect(ageLabel(1)).toBe('Oldest 1 day');
    expect(ageLabel(9)).toBe('Oldest 9 days');
  });

  it('knows every queue and step the server can send', () => {
    expect(Object.keys(QUEUE)).toEqual(['companies']);
    expect(Object.keys(GETTING_STARTED)).toEqual(['company', 'verify']);
  });
});
