import { describe, expect, it } from 'vitest';
import { operatorErrorMessage } from './error-code';

describe('operator error messages', () => {
  it.each(['forbidden', 'invalid_transition', 'quota_out_of_bounds', 'reason_required', 'not_submitted', 'domain_unverified', 'message_too_long'])('shows the backend code %s without adding a denial reason', (code) => {
    expect(operatorErrorMessage(code)).toBe(code);
  });

  it('does not expose unknown backend details', () => {
    expect(operatorErrorMessage('private company detail')).toBe('request_failed');
  });
});
