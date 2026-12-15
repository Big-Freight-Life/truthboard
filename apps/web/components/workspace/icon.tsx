/** The prototype's line icons (app.js `ICONS`) that the workspace shell uses. */
const PATHS = {
  check: 'm5 12 4 4L19 6',
  chevron: 'm6 9 6 6 6-6',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2',
  lock: 'M6 10h12v11H6zM8 10V7a4 4 0 0 1 8 0v3',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 11v6M12 7h.01',
  file: 'M14 3H6v18h12V7zM14 3v4h4M9 12h6M9 16h4',
} as const;
export type IconName = keyof typeof PATHS;

export function WsIcon({ name, className }: { name: IconName; className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
