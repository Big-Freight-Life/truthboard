import { WELL_KNOWN_VERIFY_PATH, txtRecordsVerify, verificationHost, wellKnownVerifies } from "@truthboard/core";

/**
 * How the well-known file is fetched: no redirects (a redirect could point the check at another host the claimant
 * controls), a small body and a short timeout.
 */
export const WELL_KNOWN_FETCH = Object.freeze({ maxBytes: 4_096, timeoutMs: 5_000, maxRedirects: 0 });
export type WellKnownFetch = typeof WELL_KNOWN_FETCH;

/** What the check may reach, both through packages/egress (the action wires them; tests pass fakes). */
export type DomainCheckDeps = {
  resolveTxt(name: string): Promise<string[][]>;
  fetchText(url: string, options: WellKnownFetch): Promise<{ status: number; text: string }>;
};
export type DomainCheckResult = { verified: true; method: "dns_txt" | "well_known" } | { verified: false };

/**
 * J1 domain control (spec 6 step 2): the token as a TXT record at `_truthboard.<domain>`, or as the first line of
 * `https://<domain>/.well-known/truthboard-verify.txt`. DNS first; the file only if DNS did not have it. Any egress
 * error (timeout, blocked address, too large) is simply "not found": nothing about the failure reaches the browser.
 */
export async function checkDomainControl(deps: DomainCheckDeps, domain: string, token: string): Promise<DomainCheckResult> {
  const records = await deps.resolveTxt(verificationHost(domain)).catch(() => [] as string[][]);
  if (txtRecordsVerify(records, token)) return { verified: true, method: "dns_txt" };
  const file = await deps.fetchText(`https://${domain}${WELL_KNOWN_VERIFY_PATH}`, { ...WELL_KNOWN_FETCH }).catch(() => null);
  if (file && file.status === 200 && wellKnownVerifies(file.text, token)) return { verified: true, method: "well_known" };
  return { verified: false };
}
