/**
 * WS1: the words on the system pages and the workspace shell (prototype system.js and app.js). Pure, so the unit tests
 * read them; the decision behind each page is the server's (`api.workspace.shell.gate`).
 */
export type WorkspaceArea = 'candidate' | 'recruiter' | 'manager' | 'operator';
export type SystemPageKind =
  | 'access-denied'
  | 'session-expired'
  | 'sign-in'
  | 'account-suspended'
  | 'maintenance'
  | 'unavailable'
  | 'policy-update'
  // AC1
  | 'session-unregistered'
  | 'policy-not-met'
  | 'company-closed';

/** Each system page's tab title (prototype `sysRoute`), after "Truthboard · ". */
export const SYSTEM_TITLE: Record<SystemPageKind | 'check-email', string> = {
  'access-denied': 'Access denied',
  'session-expired': 'Session expired',
  'sign-in': 'Sign in',
  'account-suspended': 'Account suspended',
  maintenance: 'Maintenance',
  unavailable: 'Not available',
  'check-email': 'Check your email',
  // RC1
  'policy-update': 'Policy update',
  // AC1: an unrecorded session is recorded by the web server before the page renders; if that fails, it reads as ended.
  'session-unregistered': 'Session expired',
  'policy-not-met': 'Security check',
  'company-closed': 'Company closed',
};

/** What a page is called on Access denied (prototype `sysPageName`). */
const PAGE_NAMES: Record<string, string> = {
  company: 'Admin', rsettings: 'Company settings', review: 'Review', saved: 'Saved', compare: 'Compare', jobs: 'Jobs', job: 'The job page',
  results: 'Results', reqs: 'Job requests', mreqs: 'Requests', racct: 'Your account', minbox: 'Shared with you', mcompare: 'Compare',
  evidence: 'My evidence', activity: 'Activity', settings: 'Settings', onboarding: 'Set up',
};
export function pageName(area: WorkspaceArea, page: string): string {
  if (area === 'operator') return 'The Truthboard admin console';
  return PAGE_NAMES[page] ?? 'This page';
}

/** "You’re signed in as a …", or the line for an account that hasn't chosen a role yet. */
export function signedInAs(as: string | null): string {
  return as === null ? 'You haven’t chosen how you’ll use Truthboard yet.' : `You’re signed in as ${/^[aeiou]/.test(as) ? 'an' : 'a'} ${as}.`;
}

/** Who can change the role (prototype `accessDeniedPage`); operator-neutral. */
export function deniedHow(need: string): string {
  return need === 'Operator' ? 'This area is only for the team that runs this Truthboard.' : 'An Admin at your company can change your role in Admin → Team.';
}

/** The workspaces the switcher names. */
export const WORKSPACE_LABEL: Record<WorkspaceArea, string> = { candidate: 'Candidate', recruiter: 'Recruiter', manager: 'Hiring manager', operator: 'Operator' };
export const WORKSPACE_HOME: Record<WorkspaceArea, string | null> = { candidate: '/candidate', recruiter: '/recruiter', manager: '/manager/requests', operator: '/operator' };

/** The top bar shows at most this many links; the rest go under More, so labels never wrap (prototype `NAV_MAX`). */
export const NAV_MAX = 6;
export type NavItem = { id: string; label: string; href: string };
export function splitNav(items: readonly NavItem[]): { shown: NavItem[]; more: NavItem[] } {
  if (items.length <= NAV_MAX) return { shown: [...items], more: [] };
  return { shown: items.slice(0, NAV_MAX - 1), more: items.slice(NAV_MAX - 1) };
}

/** The desktop-only note for the employer and operator workspaces (prototype `deskNote`); none for candidates. */
export function deskNote(area: WorkspaceArea): string | null {
  return area === 'candidate' ? null : `The ${WORKSPACE_LABEL[area].toLowerCase()} workspace is made for a larger screen: side-by-side evidence, tables and settings. Use a laptop or desktop, or widen this window.`;
}

/** Operator Home's queues (prototype `opQueues`): label and page per queue the server counts. */
export const QUEUE: Record<string, { label: string; href: string }> = {
  companies: { label: 'Companies', href: '/operator/companies' },
};
export function ageLabel(days: number | null): string {
  if (days === null) return 'Nothing waiting';
  return `Oldest ${days === 0 ? 'Today' : days === 1 ? '1 day' : `${days} days`}`;
}
/**
 * A queue's open count; a count that stopped at the server's read cap shows with a "+" (for example "1000+"). The cap
 * is on the rows read, not on the open items, so a small count can carry the "+" too ("12+"): see `readOperatorHome`.
 */
export function openCountText(count: number, capped: boolean): string {
  return capped ? `${count}+` : `${count}`;
}
export function homeLead(total: number, queues: number, capped = false): string {
  return `${openCountText(total, capped)} ${total === 1 && !capped ? 'item' : 'items'} open across ${queues} ${queues === 1 ? 'queue' : 'queues'}.`;
}

/** Getting started's steps (prototype `gsSteps`): the label and where each one is done. */
export const GETTING_STARTED: Record<string, { label: string; href: string }> = {
  company: { label: 'Set up the company', href: '/recruiter/company' },
  verify: { label: 'Verify your domain', href: '/recruiter/company' },
};
