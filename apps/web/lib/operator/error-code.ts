const OPERATOR_ERRORS = new Set([
  'forbidden',
  'invalid_transition',
  'quota_out_of_bounds',
  'reason_required',
  'not_submitted',
  'domain_unverified',
  'message_too_long',
]);

/** Show only the documented opaque error code, never server details. */
export function operatorErrorMessage(value: unknown): string {
  const message = value instanceof Error ? value.message : String(value ?? '');
  for (const code of OPERATOR_ERRORS) {
    if (message.includes(code)) return code;
  }
  return 'request_failed';
}
