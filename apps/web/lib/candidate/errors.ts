const MESSAGES: Record<string, string> = {
  forbidden: 'Sign in with a candidate account to manage your evidence.',
  invalid_url: 'Enter a public HTTPS link.',
  source_limit_reached: 'You have reached the source limit.',
  source_rate_limited: 'You have added the maximum number of sources for now. Try again later.',
  refresh_too_soon: 'This source was refreshed recently. Try again later.',
  invalid_state: 'This action is not available for the current evidence state.',
  not_found: 'This evidence is no longer available. Refresh the page.',
  cap_reached: 'You have reached the current approval capacity.',
  invalid_claim: 'Write a claim of up to 500 characters.',
  invalid_excerpts: 'Choose between one and five different excerpts.',
  check_too_soon: 'This evidence was checked a moment ago. Try again in a minute.',
  upload_ticket_limit: 'There are too many uploads in progress. Try again shortly.',
  upload_ticket_missing: 'This upload has expired. Please select the file again.',
  file_too_large: 'This file is too large to add.',
  file_unavailable: 'The uploaded file could not be read.',
  storage_id_already_registered: 'This file has already been added.',
  // C4: onboarding and settings.
  invalid_name: 'Enter your name.',
  invalid_linkedin: 'Use a LinkedIn profile URL such as https://www.linkedin.com/in/your-name.',
  invalid_bio: 'Keep your bio to 280 characters.',
  consent_version_changed: 'The consent text has changed. Reload the page and review the current version.',
  onboarding_incomplete: 'Finish the earlier steps first.',
  invalid_company_name: 'Enter a company name of up to 100 characters.',
  detail_too_short: 'Add a little more detail so the reviewer can help.',
  detail_too_long: 'Keep the details to 2,000 characters.',
  name_block_limit: 'You’ve blocked the most companies by name that you can. Unblock one to add another.',
  request_limit: 'You have the most open requests you can. Wait for a reply before sending another.',
  request_failed: 'That action could not be completed. Try again.',
};

/** Maps opaque backend codes to candidate-facing copy without exposing server details. */
export function candidateErrorMessage(value: unknown): string {
  const message = value instanceof Error ? value.message : String(value ?? '');
  for (const [code, copy] of Object.entries(MESSAGES)) if (message.includes(code)) return copy;
  return MESSAGES.request_failed!;
}
