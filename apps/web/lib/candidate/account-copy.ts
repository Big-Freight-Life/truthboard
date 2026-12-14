/**
 * Candidate-facing copy for onboarding and settings (C4), ported from the approved prototype (public.js, account.js,
 * notify.js). Text only: which points exist, the consent version and every rule come from the server (core).
 */
export const CONSENT_COPY: Record<string, { title: string; detail: string }> = {
  age: { title: 'Age and location', detail: 'I am 18 or older and live in the United States.' },
  score: { title: 'Assess my approved evidence', detail: 'Approved work samples can be compared with job requirements. Assessments describe the evidence, not my worth or ability.' },
  reveal: { title: 'Allow identity reveals', detail: 'An eligible recruiter can reveal my name and LinkedIn profile for a specific job. I’ll receive a notice with who revealed me and when. A reveal can’t be undone.' },
  human: { title: 'Decisions stay with people', detail: 'Recruiters make their own decisions. An assessment never accepts or rejects me.' },
};
export const CONSENT_ORDER = ['age', 'score', 'reveal', 'human'] as const;

export const RIGHTS_TEXT = 'What I submit is mine to share. It contains no employer secrets, client data, or other people’s personal information.';

export const ONBOARDING_STEPS = ['About you', 'How your work is used', 'Publication rights'] as const;

export const SETTINGS_TABS = [
  ['profile', 'Profile'],
  ['sharing', 'Sharing'],
  ['companies', 'Companies'],
  ['notifications', 'Notifications'],
  ['data', 'Your data'],
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number][0];
export const isSettingsTab = (value: string): value is SettingsTab => SETTINGS_TABS.some(([id]) => id === value);

export const NOTIFICATION_COPY: Record<string, { title: string; detail: string }> = {
  updates: { title: 'Updates about your work', detail: 'A company viewed or revealed your work, sent an update, or its access ended.' },
  replies: { title: 'Replies to your requests', detail: 'A reply to a review or correction request.' },
  policy: { title: 'Policy changes', detail: 'The privacy notice or terms change. Changes that need your OK are always emailed.' },
  invites: { title: 'Invites', detail: 'A company asks to see your work.' },
};
export const NOTIFICATION_ORDER = ['updates', 'replies', 'policy', 'invites'] as const;
export const ALWAYS_SENT = ['Sign-in links and codes', 'A company revealing your profile', 'Changes to the terms or privacy notice that need your OK', 'Account deletion and data export confirmations', 'Privacy request confirmations and replies'];

export const REQUEST_COPY: Record<string, { title: string; detail: string }> = {
  review: { title: 'Human review of an assessment', detail: 'A person re-reads the evidence and the assessment.' },
  correct: { title: 'Correct something', detail: 'Something in your profile or an excerpt is wrong.' },
};

export const ACCESS_KIND_COPY: Record<string, string> = {
  reveal: 'Revealed your profile',
  'identity-read': 'Viewed your revealed profile',
  'document-access': 'Opened one of your documents',
  'evidence-read': 'Read your approved evidence',
};
