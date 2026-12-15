/**
 * IN1: wording for the operator's Instance page and the public status page (prototype instance.js, fulfil.js,
 * legal.js). Display only: the server decides every rule and reports opaque codes, shown through
 * `instanceErrorMessage`. Operator-neutral: "the team that runs this Truthboard", never a named company.
 */

export type InstanceMode = 'single' | 'multiple';
export type SingleModeBlock = 'too_many_companies' | 'company_suspended';

/** The two modes (instance.js `INSTANCE_MODES`). Single is the usual choice for a new instance, never preselected. */
export const MODE_COPY: Record<InstanceMode, readonly [label: string, description: string]> = {
  single: ['Single company', 'One organization hires here.'],
  multiple: ['Multiple companies', 'Several organizations, each approved by the operator before it can publish.'],
};
export const SUGGESTED_MODE: InstanceMode = 'single';
export const modeLabel = (mode: InstanceMode) => `${MODE_COPY[mode][0]}${mode === SUGGESTED_MODE ? ' (usual for a new instance)' : ''}`;

/** The company count as shown: the server counts rejected companies never, and the rest up to 1000. */
export const companyCountText = (count: number) => count >= 1000 ? '1000+ companies' : `${count} ${count === 1 ? 'company' : 'companies'}`;

/** Why Single company can't be chosen now (instance.js). */
export function singleBlockedText(blocked: SingleModeBlock, count: number): string {
  if (blocked === 'too_many_companies') return `Single company needs one company or none. There are ${companyCountText(count)} here now, and switching never removes one.`;
  return 'The only company here is suspended. Resolve that in company review before switching to single company.';
}

/** Who the instance is run for (instance.js `instancePage`). */
export function whoText(mode: InstanceMode, runFor: { name: string; domain: string | null } | null, count: number): string {
  if (mode === 'single') {
    if (runFor) return `This Truthboard is run for ${runFor.name}${runFor.domain ? ` (${runFor.domain})` : ''}.`;
    return count > 0 ? 'A company is set up here and is approved once its domain is verified. No other company can be set up meanwhile.' : 'No company yet. The first company set up here is approved once its domain is verified.';
  }
  return `${companyCountText(count)} on this instance.`;
}

/** The Companies page on a single-company instance (instance.js `instNotUsedPage`). */
export const notUsedText = (runFor: string | null) => runFor
  ? `This Truthboard is run for ${runFor}. It was approved automatically once its domain was verified.`
  : 'The first company set up here is approved automatically once its domain is verified.';

/** What an incident can affect (legal.js `STATUS_PARTS`), by the server's keys. */
export const STATUS_PARTS = [
  ['web_app', 'Web app'],
  ['sign_in', 'Sign-in'],
  ['evidence_processing', 'Evidence processing'],
  ['ai_ratings', 'AI ratings'],
  ['email', 'Email'],
] as const;
export type StatusPart = (typeof STATUS_PARTS)[number][0];
export const PART_LABEL: Record<string, string> = Object.fromEntries(STATUS_PARTS);

/** An incident's state (fulfil.js `INC_STATES`). A new incident is investigating or identified. */
export const INCIDENT_STATES = [['investigating', 'Investigating'], ['identified', 'Identified'], ['resolved', 'Resolved']] as const;
export const STATE_LABEL: Record<string, string> = Object.fromEntries(INCIDENT_STATES);
export const NEW_INCIDENT_STATES = INCIDENT_STATES.slice(0, 2);

/**
 * The public status page (fulfil.js `statusPage2`). Truthboard does not monitor its own systems yet, so the page says
 * what it knows: the incidents the operator posted, never a claim that everything works.
 */
export const INCIDENT_STATUS_COPY = {
  noneOpen: 'No open incidents.',
  whoPosts: 'The team that runs this Truthboard posts incidents here.',
  partClear: 'No reported issues',
  unavailable: 'Status isn’t available right now. Try again in a few minutes.',
  // WS1: maintenance, as the operator set it (fulfil.js `statusPage2`).
  maintenance: 'Down for planned maintenance.',
  maintenanceDetail: 'The team that runs this Truthboard is making updates. Your work and settings are safe.',
  partMaintenance: 'Maintenance',
} as const;

/**
 * Subprocessor notices: shown with sending off until notifications exist. TODO(NT1): the notification outbox sends
 * "announce a change" to subscribers; nothing is stored or sent before then.
 */
/**
 * Clearing a squatter on a single-company instance: a company holds setup from the moment it is set up, so the operator
 * can reject one whose domain isn't verified (the server allows nothing else here), telling it why.
 */
export const UNVERIFIED_COPY = {
  heading: 'Companies waiting for domain verification',
  intro: 'While a company here hasn’t verified its domain, no other company can be set up. If it isn’t the company this Truthboard is run for, reject it so the right one can set up.',
  none: 'No company is waiting for domain verification.',
  reason: 'Reason (audit log only)',
  message: 'Message to the company',
  warning: 'Rejecting can’t be undone: the company can’t be reviewed again or verify its domain here.',
  rejected: 'Company rejected. Setup is open again.',
} as const;

export const SUBPROCESSOR_SENDING_OFF = 'Announcements are sent once notifications are added to this Truthboard. Nothing is stored or sent yet.';

const MESSAGES: Record<string, string> = {
  forbidden: 'Sign in with an operator account to change instance settings.',
  too_many_companies: 'Single company needs one company or none on this instance.',
  company_suspended: 'The only company here is suspended. Resolve that in company review first.',
  message_required: 'Write a message to the company before rejecting it.',
  reason_required: 'Give a reason for the audit log.',
  single_company_instance: 'Only a company whose domain isn’t verified can be rejected on a single-company instance.',
  instance_settings_ambiguous: 'This instance has more than one settings record, so it works as multiple companies. Ask whoever deploys this Truthboard to remove the extra record.',
  instance_name_too_long: 'Keep the instance name to 60 characters.',
  incident_title_required: 'Give the incident a title.',
  incident_title_too_long: 'Keep the title to 120 characters.',
  incident_part_invalid: 'Choose what’s affected.',
  incident_state_invalid: 'Choose a status.',
  incident_detail_too_long: 'Keep the details to 600 characters.',
  not_found: 'That incident wasn’t found. Refresh the page.',
  already_resolved: 'That incident is already resolved.',
  request_failed: 'That action could not be completed. Try again.',
};

/** The documented opaque code in a backend error, matched whole, never a server detail. */
export function instanceErrorCode(value: unknown): string {
  const data = (value as { data?: unknown } | null)?.data;
  if (typeof data === 'string' && data in MESSAGES) return data;
  const message = value instanceof Error ? value.message : String(value ?? '');
  for (const token of message.split(/[^a-z_]+/)) if (token in MESSAGES) return token;
  return 'request_failed';
}
export const instanceErrorMessage = (value: unknown) => MESSAGES[instanceErrorCode(value)]!;

/** (WS1) The Instance page's maintenance line, by state. Operator-neutral. */
export const MAINTENANCE_COPY = {
  off: 'Turn this on during planned updates. Candidates and employers see a maintenance page; this console and the status page stay open.',
  on: 'Maintenance is on. Candidates and employers see the maintenance page until you end it.',
} as const;
