import { describe, expect, it } from 'vitest';
import { WHO_RUNS_GENERIC, whoRunsAnswer } from './employers-copy';

describe('For employers: who runs Truthboard', () => {
  it('gives the generic answer on a multi-company instance (no run-for company)', () => {
    expect(whoRunsAnswer(null)).toBe(WHO_RUNS_GENERIC);
    expect(WHO_RUNS_GENERIC).toMatch(/^Whoever runs a copy\./);
  });

  it('names the run-for company on a single-company instance', () => {
    expect(whoRunsAnswer('Northwind')).toBe('This Truthboard is run for Northwind. Truthboard is free, open-source software under the Apache License 2.0. If you run your own copy, you operate it and the hiring rules apply to you.');
    expect(whoRunsAnswer('Northwind')).not.toContain('Whoever runs a copy');
  });

  it('stays open source only: no pricing, plans, billing or pilot', () => {
    for (const text of [whoRunsAnswer(null), whoRunsAnswer('Northwind')]) expect(text).not.toMatch(/pricing|\bprices?\b|\bplans?\b|billing|pilot|purchase|subscription/i);
  });
});
