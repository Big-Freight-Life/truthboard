import { describe, expect, test } from 'vitest';
import { candidateErrorMessage } from './errors';

describe('candidateErrorMessage', () => {
  test('maps documented candidate error codes to friendly copy', () => {
    expect(candidateErrorMessage(new Error('ConvexError: cap_reached'))).toMatch(/approval capacity/);
    expect(candidateErrorMessage('invalid_url')).toMatch(/HTTPS/);
  });
  test('explains refused edits and a re-check requested too soon', () => {
    expect(candidateErrorMessage(new Error('ConvexError: invalid_claim'))).toMatch(/up to 500 characters/);
    expect(candidateErrorMessage(new Error('ConvexError: invalid_excerpts'))).toMatch(/one and five different excerpts/);
    expect(candidateErrorMessage(new Error('ConvexError: check_too_soon'))).toMatch(/Try again in a minute/);
  });
  test('does not expose unknown backend details', () => {
    expect(candidateErrorMessage(new Error('private stack trace'))).toBe('That action could not be completed. Try again.');
  });
});
