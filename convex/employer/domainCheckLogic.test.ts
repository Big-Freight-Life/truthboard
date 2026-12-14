import { describe, expect, it } from "vitest";
import { WELL_KNOWN_FETCH, checkDomainControl, type DomainCheckDeps } from "./domainCheckLogic";

const TOKEN = "truthboard-verify=0123456789abcdef";
function deps(answers: { txt?: string[][] | Error; file?: { status: number; text: string } | Error }) {
  const calls: string[] = [];
  const fetchOptions: unknown[] = [];
  const d: DomainCheckDeps = {
    async resolveTxt(name) {
      calls.push(`txt ${name}`);
      if (answers.txt instanceof Error) throw answers.txt;
      return answers.txt ?? [];
    },
    async fetchText(url, options) {
      calls.push(`get ${url}`);
      fetchOptions.push(options);
      if (answers.file instanceof Error) throw answers.file;
      return answers.file ?? { status: 404, text: "" };
    },
  };
  return { d, calls, fetchOptions };
}

describe("checkDomainControl (J1)", () => {
  it("verifies by the TXT record first, without fetching the file", async () => {
    const { d, calls } = deps({ txt: [[TOKEN]] });
    expect(await checkDomainControl(d, "northwind.example", TOKEN)).toEqual({ verified: true, method: "dns_txt" });
    expect(calls).toEqual(["txt _truthboard.northwind.example"]);
  });

  it("falls back to the well-known file over https", async () => {
    const { d, calls } = deps({ txt: [["other"]], file: { status: 200, text: `${TOKEN}\n` } });
    expect(await checkDomainControl(d, "northwind.example", TOKEN)).toEqual({ verified: true, method: "well_known" });
    expect(calls).toEqual(["txt _truthboard.northwind.example", "get https://northwind.example/.well-known/truthboard-verify.txt"]);
  });

  it("fetches the file with no redirects, a small size cap and a timeout", async () => {
    const { d, fetchOptions } = deps({ file: { status: 200, text: TOKEN } });
    await checkDomainControl(d, "northwind.example", TOKEN);
    expect(fetchOptions).toEqual([{ maxBytes: 4_096, timeoutMs: 5_000, maxRedirects: 0 }]);
    expect(WELL_KNOWN_FETCH.maxRedirects).toBe(0);
  });

  it("is not verified by a wrong token, a non-200 file, or egress errors", async () => {
    expect(await checkDomainControl(deps({ txt: [["truthboard-verify=nope"]], file: { status: 200, text: "nope" } }).d, "n.example", TOKEN)).toEqual({ verified: false });
    expect(await checkDomainControl(deps({ file: { status: 404, text: TOKEN } }).d, "n.example", TOKEN)).toEqual({ verified: false });
    expect(await checkDomainControl(deps({ txt: new Error("timeout"), file: new Error("blocked_address") }).d, "n.example", TOKEN)).toEqual({ verified: false });
    expect(await checkDomainControl(deps({ txt: new Error("timeout"), file: { status: 200, text: TOKEN } }).d, "n.example", TOKEN)).toEqual({ verified: true, method: "well_known" });
  });
});
