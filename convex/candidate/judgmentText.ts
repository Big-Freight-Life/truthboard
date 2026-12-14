/**
 * Masks what the judgment state checker (packages/judgment/state.ts) refuses as links and emails, so ordinary evidence
 * that quotes a URL or an address can still be checked. The patterns mirror the checker's link and email patterns.
 * Anything else it refuses (a bare domain-like word such as "example.com", or a hidden term) is left alone: the checker
 * still refuses it and the caller reports masking_refused. Masking never weakens the checker, which runs afterwards.
 */
const LINK = /\b(?:[a-z][a-z\d+.-]*:\/\/|www\.)[^\s<>"']*/giu;
const EMAIL = /[\w.+-]+@[\w.-]+/gu;

export function maskLinksAndEmails(text: string): string {
  return text.replace(LINK, "[link omitted]").replace(EMAIL, "[email omitted]");
}
