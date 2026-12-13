import { describe, expect, it } from "vitest";
import { EgressError, type EgressResponse } from "@truthboard/egress";
import { fetchAndExtract, extractPlainText } from "./ingestLogic";
import { MAX_REDIRECTS, MAX_STORED_CHARS } from "./sourceLimits";

const response = (bodyText: string, type = "text/html", status = 200): EgressResponse => ({ status, bodyText, body: new TextEncoder().encode(bodyText), headers: { "content-type": type } as EgressResponse["headers"] });

describe("generic link ingestion", () => {
  it("extracts plain text, dropping active content", async () => {
    const result = await fetchAndExtract(async () => response("<h1>Hello</h1><script>steal()</script><p>World &amp; friends</p>"), "https://example.com/");
    expect(result.status).toBe("ingested");
    if (result.status === "ingested") expect(result.text).toBe("Hello\n\nWorld & friends");
    expect(extractPlainText("<style>x</style><p>ok</p>")).toBe("ok");
  });

  it("passes the hard byte, timeout and redirect caps to the egress client", async () => {
    let received: unknown;
    const fake = async (_url: string, options?: unknown) => { received = options; return response("readable", "text/plain"); };
    await fetchAndExtract(fake, "https://example.com/");
    expect(received).toEqual({ maxBytes: 1_048_576, timeoutMs: 10_000, maxRedirects: 3 });
    expect(MAX_REDIRECTS).toBe(3);
  });

  it("fails closed on non-HTTPS, private, metadata and mapped IPv6 URLs before egress", async () => {
    let calls = 0;
    const fake = async () => { calls++; return response("ok", "text/plain"); };
    for (const url of ["http://example.com", "https://127.0.0.1", "https://169.254.169.254", "https://[::ffff:127.0.0.1]"]) {
      expect((await fetchAndExtract(fake, url)).status).toBe("failed");
    }
    expect(calls).toBe(0);
  });

  it("maps egress rejection codes to candidate-visible messages", async () => {
    for (const code of ["blocked_address", "dns_failed", "redirect_invalid", "too_many_redirects", "response_too_large", "timeout", "request_failed"] as const) {
      const result = await fetchAndExtract(async () => { throw new EgressError(code); }, "https://example.com/");
      expect(result.status).toBe("failed");
      if (result.status === "failed") expect(result.message.length).toBeGreaterThan(10);
    }
  });

  it("rejects non-text and empty responses with visible unreadable status", async () => {
    expect((await fetchAndExtract(async () => response("x", "application/pdf"), "https://example.com")).status).toBe("unreadable");
    expect((await fetchAndExtract(async () => response("<script>x</script>"), "https://example.com")).status).toBe("unreadable");
  });
});

describe("fetchAndExtract responses", () => {
  const run = (res: EgressResponse) => fetchAndExtract(async () => res, "https://example.com/");

  it("ingests a plain text page and keeps its text as is", async () => {
    const result = await run(response("  Plain notes\n\nsecond paragraph  ", "text/plain; charset=utf-8"));
    expect(result).toMatchObject({ status: "ingested", text: "Plain notes\n\nsecond paragraph" });
  });

  it("matches the content type case-insensitively and ignores parameters", async () => {
    expect((await run(response("<p>x</p>", "TEXT/HTML; charset=UTF-8"))).status).toBe("ingested");
  });

  it("fails a non-success status with a message that tells a temporary outage from a page that cannot be opened", async () => {
    const missing = await run(response("nope", "text/html", 404));
    const outage = await run(response("down", "text/html", 503));
    expect([missing.status, outage.status]).toEqual(["failed", "failed"]);
    expect(missing).toMatchObject({ message: expect.stringContaining("public") });
    expect(outage).toMatchObject({ message: expect.stringContaining("temporarily unavailable") });
    expect((await run(response("redirect?", "text/html", 301))).status).toBe("failed");
    expect((await run(response("early", "text/html", 199))).status).toBe("failed");
  });

  it("reads a body type from the first content-type header when several are sent", async () => {
    const res = { ...response("<p>x</p>"), headers: { "content-type": ["text/html", "application/pdf"] } as unknown as EgressResponse["headers"] };
    expect((await run(res)).status).toBe("ingested");
  });

  it("refuses readable text that is larger than the stored limit", async () => {
    const big = "a".repeat(MAX_STORED_CHARS + 1);
    expect(await run(response(big, "text/plain"))).toMatchObject({ status: "failed", message: expect.stringContaining("too large") });
    expect((await run(response("a".repeat(MAX_STORED_CHARS), "text/plain"))).status).toBe("ingested");
  });

  it("shows the specific message for every egress error code, and a generic one for an unknown error", async () => {
    const messages = new Set<string>();
    for (const code of ["invalid_url", "ip_literal_host", "host_not_allowlisted", "dns_failed", "blocked_address", "redirect_invalid", "too_many_redirects", "request_failed", "timeout", "response_too_large", "invalid_options"] as const) {
      const result = await fetchAndExtract(async () => { throw new EgressError(code); }, "https://example.com/");
      if (result.status === "failed") messages.add(result.message);
    }
    expect(messages.size).toBeGreaterThanOrEqual(8);
    const unknown = await fetchAndExtract(async () => { throw new Error("socket exploded at 10.0.0.5"); }, "https://example.com/");
    expect(unknown).toMatchObject({ status: "failed" });
    if (unknown.status === "failed") expect(unknown.message).not.toMatch(/10\.0\.0\.5|socket|exploded/);
  });
});

describe("fetchAndExtract headers", () => {
  it("finds the content type whatever the case of the header name", async () => {
    const res = { ...response("<p>x</p>"), headers: { "Content-Type": "text/html" } as unknown as EgressResponse["headers"] };
    expect((await fetchAndExtract(async () => res, "https://example.com/")).status).toBe("ingested");
  });
});

describe("extractPlainText raw-text elements", () => {
  it("only a closing tag with exactly the same name ends a script, not a longer name that starts with it", () => {
    expect(extractPlainText("<script>x</scripture><p>inside script</p></script><p>after</p>")).toBe("after");
    expect(extractPlainText("<style>a</styles><p>inside style</p></style><p>after</p>")).toBe("after");
    expect(extractPlainText("<script>x</script2><p>hidden</p></script><p>after</p>")).toBe("after");
  });

  it("accepts a closing tag followed by whitespace, a slash or the end of the tag, in any case", () => {
    expect(extractPlainText("<script>x</script ><p>a</p>")).toBe("a");
    expect(extractPlainText("<script>x</SCRIPT\n><p>a</p>")).toBe("a");
    expect(extractPlainText("<script>x</script/><p>a</p>")).toBe("a");
    expect(extractPlainText("<script>x</script\t><p>a</p>")).toBe("a");
  });

  it("a raw-text element whose only closing tags have a longer name drops the rest of the page", () => {
    expect(extractPlainText("<p>safe</p><script>x</scripture><p>leak</p>")).toBe("safe");
  });

  it("handles many prefix lookalikes without slowing down", () => {
    const body = "<script>" + "</scripture>".repeat(80_000);
    const start = performance.now();
    expect(extractPlainText(body)).toBe("");
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe("extractPlainText", () => {
  it("separates paragraphs, line breaks and list items on their own", () => {
    expect(extractPlainText("<p>one</p><p>two</p>")).toBe("one\n\ntwo");
    expect(extractPlainText("x<br>y")).toBe("x\n\ny");
    expect(extractPlainText("<ul><li>a</li><li>b</li></ul>")).toBe("a\n\nb");
    expect(extractPlainText("<tr><th>a</th><th>b</th></tr>")).toBe("a b");
  });

  it("removes numeric entities for control characters and for characters outside Unicode without throwing", () => {
    expect(extractPlainText("<p>a&#0;b&#7;c&#127;d&#128;e&#159;f</p>")).toBe("abcdef");
    expect(() => extractPlainText("<p>&#99999999;&#x110000;&#xFFFFFF;</p>")).not.toThrow();
    expect(extractPlainText("<p>x&#99999999;y&#x110000;z</p>")).toBe("xyz");
  });

  it("collapses three or more line breaks to one blank line", () => {
    expect(extractPlainText("a\n\n\nb")).toBe("a\n\nb");
    expect(extractPlainText("a\n\n\n\n\nb")).toBe("a\n\nb");
    expect(extractPlainText("a\n\nb")).toBe("a\n\nb");
  });

  it("does not end a tag at a '>' inside a quoted attribute value", () => {
    expect(extractPlainText('<p>x</p><a title="a > b" href=\'c>d\'>visible</a><p>y</p>')).toBe("x\n\nvisible\n\ny");
  });

  it("a self-closing raw-text element does not swallow the rest of the page", () => {
    expect(extractPlainText("<p>a</p><svg/><p>b</p>")).toBe("a\n\nb");
  });

  it("skips a doctype and processing instructions", () => {
    expect(extractPlainText("<!DOCTYPE html><?xml version=\"1.0\"?><p>x</p>")).toBe("x");
  });

  it("separates table cells so neighbouring words do not run together", () => {
    expect(extractPlainText("<table><tr><td>one</td><td>two</td></tr></table>")).toBe("one two");
  });

  it("drops scripts, styles, comments, noscript, svg, iframes, objects and templates, in any case", () => {
    const html = "<p>keep</p><SCRIPT type=x>a()</SCRIPT ><Style>b{}</style><!-- hidden --><noscript>n</noscript><svg><text>t</text></svg><iframe src=x>f</iframe><object>o</object><template>m</template><p>also</p>";
    expect(extractPlainText(html)).toBe("keep\n\nalso");
  });

  it("turns block elements and line breaks into paragraph breaks and inline tags into nothing", () => {
    expect(extractPlainText("<div>one</div><div>two <b>bold</b> <i>it</i></div><br>three<h2>four</h2><li>five</li>")).toBe("one\n\ntwo bold it\n\nthree\n\nfour\n\nfive");
  });

  it("decodes each entity exactly once, so an escaped entity cannot turn into markup", () => {
    expect(extractPlainText("<p>&amp;lt;script&amp;gt; &lt;b&gt; &amp; &quot;q&quot; &#39;s&#39; &nbsp;x</p>")).toBe("&lt;script&gt; <b> & \"q\" 's' x");
    expect(extractPlainText("<p>&#65;&#x42;&#x1F600;&#0;&#xD800;&#99999999;</p>")).toBe("AB\u{1F600}");
  });

  it("removes control characters and collapses whitespace", () => {
    expect(extractPlainText("<p>a\u0000\u0007b\t\t c\r\n\r\n\r\n\r\nd</p>")).toBe("a b c\n\nd");
  });

  it("treats a '<' that does not start a tag as text", () => {
    expect(extractPlainText("<p>1 < 2 and 3 <4</p>")).toBe("1 < 2 and 3 <4");
  });

  it("drops an unterminated tag, comment or raw-text element and everything after it, instead of leaking it as text", () => {
    expect(extractPlainText("<p>safe</p><script>alert(1)")).toBe("safe");
    expect(extractPlainText("<p>safe</p><!-- never closed <p>x</p>")).toBe("safe");
    expect(extractPlainText("<p>safe</p><a href=\"x")).toBe("safe");
  });

  it("never lets markup survive into the text", () => {
    const text = extractPlainText('<img src=x onerror=alert(1)><a href="javascript:x">link</a><p onclick=y>text</p>');
    expect(text).toBe("link\n\ntext");
    expect(text).not.toMatch(/[<>]/);
  });

  it("stays fast on hostile 1 MiB pages that would make a backtracking regex run for minutes", () => {
    const limit = 1_048_576;
    const hostile = [
      "<script>".repeat(130_000),
      "<style ".repeat(150_000),
      "<".repeat(limit),
      "<!--".repeat(250_000),
      "<svg>".repeat(200_000),
      "<script></style>".repeat(65_000),
      "<a ".repeat(350_000),
      "&".repeat(limit),
      "<p>".repeat(350_000),
    ];
    for (const body of hostile) {
      const start = performance.now();
      extractPlainText(body.slice(0, limit));
      expect(performance.now() - start, body.slice(0, 12)).toBeLessThan(1500);
    }
  });
});
