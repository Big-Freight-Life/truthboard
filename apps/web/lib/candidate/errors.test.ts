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
  test('explains onboarding and settings refusals (C4)', () => {
    expect(candidateErrorMessage(new Error('ConvexError: invalid_name'))).toBe('Enter your name.');
    expect(candidateErrorMessage(new Error('ConvexError: invalid_linkedin'))).toMatch(/linkedin\.com\/in\/your-name/);
    expect(candidateErrorMessage(new Error('ConvexError: invalid_company_name'))).toMatch(/company name/);
    expect(candidateErrorMessage(new Error('ConvexError: consent_version_changed'))).toMatch(/consent text has changed/);
    expect(candidateErrorMessage(new Error('ConvexError: detail_too_short'))).toMatch(/more detail/);
    expect(candidateErrorMessage(new Error('ConvexError: name_block_limit'))).toMatch(/Unblock one/);
    expect(candidateErrorMessage(new Error('ConvexError: request_limit'))).toMatch(/open requests/);
  });
  test('does not expose unknown backend details', () => {
    expect(candidateErrorMessage(new Error('private stack trace'))).toBe('That action could not be completed. Try again.');
  });
});
