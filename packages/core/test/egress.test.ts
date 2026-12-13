import { describe, expect, it } from "vitest";
import {
  isPublicIp,
  pickPinnedAddress,
  validateGenericHttpsUrl,
  validateRedirect,
  validateVideoUrl,
} from "../src/egress";

// Independent reference list and arithmetic, so the tests never trust the code under test.
// (IANA IPv4 special-purpose registry, plus deployment-specific platform addresses.)
const EXPECTED_BLOCKED_IPV4 = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
  "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15",
  "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4", "168.63.129.16/32",
];
const toInt = (ip: string) => ip.split(".").reduce((a, o) => a * 256 + Number(o), 0);
const toIp = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");
const range = (cidr: string): [number, number] => {
  const [base, bits] = cidr.split("/");
  const size = 2 ** (32 - Number(bits));
  const start = Math.floor(toInt(base!) / size) * size;
  return [start, start + size - 1];
};
const blockedByAny = (n: number) =>
  EXPECTED_BLOCKED_IPV4.some((c) => {
    const [lo, hi] = range(c);
    return n >= lo && n <= hi;
  });

describe("isPublicIp: IPv4 ranges, each tested at both edges and just outside", () => {
  for (const cidr of EXPECTED_BLOCKED_IPV4) {
    const [lo, hi] = range(cidr);
    it(`blocks ${cidr} (first and last address)`, () => {
      expect(isPublicIp(toIp(lo)), toIp(lo)).toBe(false);
      expect(isPublicIp(toIp(hi)), toIp(hi)).toBe(false);
    });
    it(`treats the neighbours of ${cidr} by whether another blocked range covers them`, () => {
      for (const n of [lo - 1, hi + 1]) {
        if (n < 0 || n > 2 ** 32 - 1) continue;
        expect(isPublicIp(toIp(n)), toIp(n)).toBe(!blockedByAny(n));
      }
    });
  }
  it("accepts ordinary public addresses", () => {
    for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.255.255", "172.32.0.1", "100.63.255.255", "100.128.0.1", "11.0.0.1"]) {
      expect(isPublicIp(ip), ip).toBe(true);
    }
  });
  it("blocks the cloud metadata and Azure platform addresses explicitly", () => {
    expect(isPublicIp("169.254.169.254")).toBe(false);
    expect(isPublicIp("168.63.129.16")).toBe(false);
    expect(isPublicIp("168.63.129.15")).toBe(true);
    expect(isPublicIp("168.63.129.17")).toBe(true);
  });
});

describe("isPublicIp: IPv6", () => {
  it("accepts ordinary global unicast addresses", () => {
    for (const ip of ["2606:4700:4700::1111", "2001:4860:4860::8888", "2001:200::1", "2003::1", "3fff:1000::1", "2000::1"]) {
      expect(isPublicIp(ip), ip).toBe(true);
    }
  });
  it("blocks special-purpose ranges inside global unicast, at both edges", () => {
    const bad = [
      "2001::", "2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff", "2001:2::1", // 2001::/23 incl. benchmarking
      "2001:db8::", "2001:db8:ffff:ffff:ffff:ffff:ffff:ffff", // documentation
      "2002::", "2002:ffff:ffff:ffff:ffff:ffff:ffff:ffff", // 6to4
      "3fff::", "3fff:fff:ffff:ffff:ffff:ffff:ffff:ffff", "3fff::1", // 3fff::/20 documentation
    ];
    for (const ip of bad) expect(isPublicIp(ip), ip).toBe(false);
  });
  it("blocks everything outside global unicast", () => {
    const bad = [
      "::", "::1", "::1.2.3.4", "::2", "64:ff9b::808:808", "64:ff9b:1::1", "100::1", "5f00::1",
      "fc00::", "fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", "fe80::1", "febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
      "fec0::1", "ff00::", "ff02::1", "1fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff", "4000::1",
    ];
    for (const ip of bad) expect(isPublicIp(ip), ip).toBe(false);
  });
  it("parses uppercase hexadecimal: public stays public, blocked stays blocked", () => {
    expect(isPublicIp("2A00:1450:4001:81B::200E")).toBe(true);
    for (const ip of ["FE80::1", "FC00::1", "2001:DB8::1", "::FFFF:A00:1"]) expect(isPublicIp(ip), ip).toBe(false);
  });
  it("classifies v4-mapped addresses by the embedded IPv4 address", () => {
    for (const ip of ["::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:7f00:1", "::ffff:a00:1", "::ffff:169.254.169.254", "::ffff:168.63.129.16"]) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
    expect(isPublicIp("::ffff:8.8.8.8")).toBe(true);
    expect(isPublicIp("::ffff:808:808")).toBe(true);
  });
  it("rejects garbage, octal-looking and non-IP strings", () => {
    for (const ip of ["", "localhost", "999.1.1.1", "010.0.0.1", "1.2.3", "8.8.8.8/32", "fe80::1%eth0", "example.com", "2001:db8:::1"]) {
      expect(isPublicIp(ip), ip).toBe(false);
    }
  });
  it("rejects IPv6 compression that does not stand for at least one group", () => {
    expect(isPublicIp("2600:0:0:0:0:0:0:1::")).toBe(false);
    expect(isPublicIp("2600:0:0:0:0:0:0:1")).toBe(true);
  });
});

describe("pickPinnedAddress", () => {
  it("pins the first address when every resolved address is public", () => {
    expect(pickPinnedAddress(["8.8.8.8", "1.1.1.1"])).toEqual({ ok: true, address: "8.8.8.8" });
  });
  it("rejects when ANY resolved address is non-public (rebinding defence)", () => {
    expect(pickPinnedAddress(["8.8.8.8", "169.254.169.254"])).toEqual({ ok: false, reason: "non_public_address:169.254.169.254" });
  });
  it("rejects the classifier bypasses found in review: benchmarking, documentation, Azure", () => {
    for (const ip of ["2001:2::1", "3fff::1", "168.63.129.16"]) {
      expect(pickPinnedAddress([ip]), ip).toEqual({ ok: false, reason: `non_public_address:${ip}` });
    }
  });
  it("rejects an empty resolution", () => {
    expect(pickPinnedAddress([])).toEqual({ ok: false, reason: "no_addresses" });
  });
});

describe("validateVideoUrl", () => {
  const yt = "dQw4w9WgXcQ";
  it("canonicalizes YouTube forms", () => {
    for (const url of [
      `https://www.youtube.com/watch?v=${yt}&t=10`,
      `https://youtube.com/watch?v=${yt}`,
      `https://m.youtube.com/watch?v=${yt}`,
      `https://youtu.be/${yt}?si=abc`,
      `https://www.youtube.com/shorts/${yt}`,
      `https://www.youtube.com/embed/${yt}`,
      `https://www.youtube.com/live/${yt}`,
      `https://www.youtube.com./watch?v=${yt}`,
    ]) {
      expect(validateVideoUrl(url), url).toEqual({
        ok: true,
        provider: "youtube",
        videoId: yt,
        canonicalUrl: `https://www.youtube.com/watch?v=${yt}`,
      });
    }
  });
  it("canonicalizes Vimeo forms and preserves the privacy hash for unlisted videos", () => {
    const plain = { ok: true, provider: "vimeo", videoId: "123456", canonicalUrl: "https://vimeo.com/123456" };
    expect(validateVideoUrl("https://vimeo.com/123456")).toMatchObject(plain);
    expect(validateVideoUrl("https://player.vimeo.com/video/123456")).toMatchObject(plain);
    const hashed = { ok: true, canonicalUrl: "https://vimeo.com/123456/abcdef0123" };
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123")).toMatchObject(hashed);
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123")).toMatchObject(hashed);
    expect(validateVideoUrl("https://player.vimeo.com/video/123456?h=abcdef0123&autoplay=1")).toMatchObject(hashed);
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123?h=abcdef0123")).toMatchObject(hashed);
  });
  it("rejects conflicting or malformed Vimeo hashes", () => {
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123?h=ffffff9999")).toEqual({ ok: false, reason: "conflicting_vimeo_hash" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=ab")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=ab!cdef0123")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("rejects other hosts, lookalikes and subdomain tricks", () => {
    for (const url of [
      "https://evil.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
      "https://notyoutube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.evil/watch?v=dQw4w9WgXcQ",
      "https://loom.com/share/abc",
    ]) {
      expect(validateVideoUrl(url), url).toEqual({ ok: false, reason: "host_not_allowlisted" });
    }
  });
  it("rejects non-https, credentials, ports, and malformed ids", () => {
    expect(validateVideoUrl("http://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "not_https" });
    expect(validateVideoUrl("https://user:pw@www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "credentials_in_url" });
    expect(validateVideoUrl("https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "non_default_port" });
    expect(validateVideoUrl("https://www.youtube.com/watch?v=short")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://vimeo.com/abc")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("not a url")).toEqual({ ok: false, reason: "invalid_url" });
    expect(validateVideoUrl("javascript:alert(1)")).toEqual({ ok: false, reason: "not_https" });
  });
  it("rejects an eleven-character YouTube id containing forbidden characters", () => {
    for (const bad of ["abcdefghij%26", "abcdefghi%2Fk", "abcdefghi%20k", "abcdefghi.k", "abcdefghi%3Dk", "abcdefghi%3Fk", "abcdefghi%25k"]) {
      expect(validateVideoUrl(`https://www.youtube.com/watch?v=${bad}`), bad).toEqual({ ok: false, reason: "invalid_video_id" });
    }
    expect(validateVideoUrl("https://youtu.be/abcdefghi.k")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("rejects a Vimeo id that merely starts with digits", () => {
    for (const bad of ["123abc", "123-456", "1a", "12.5"]) {
      expect(validateVideoUrl(`https://vimeo.com/${bad}`), bad).toEqual({ ok: false, reason: "invalid_video_id" });
    }
    expect(validateVideoUrl("https://player.vimeo.com/video/123abc")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("accepts www.vimeo.com and YouTube ids that contain underscores and hyphens", () => {
    expect(validateVideoUrl("https://www.vimeo.com/123456")).toMatchObject({ ok: true, canonicalUrl: "https://vimeo.com/123456" });
    for (const id of ["a_b-c_d-e_f", "-----------", "___________"]) {
      expect(validateVideoUrl(`https://youtu.be/${id}`), id).toMatchObject({ ok: true, videoId: id });
    }
  });
  it("rejects a Vimeo player URL whose path is not /video/<id>", () => {
    expect(validateVideoUrl("https://player.vimeo.com/not-video/123456")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://player.vimeo.com/123456")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("rejects password-only credentials", () => {
    expect(validateVideoUrl("https://:pw@www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "credentials_in_url" });
    expect(validateVideoUrl("https://user@www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "credentials_in_url" });
  });
  it("rejects a malformed Vimeo privacy hash in the PATH on its own", () => {
    for (const url of ["https://vimeo.com/123456/ab", "https://vimeo.com/123456/ab!cdef0123", "https://vimeo.com/123456/" + "a".repeat(40)]) {
      expect(validateVideoUrl(url), url).toEqual({ ok: false, reason: "invalid_video_id" });
    }
  });
  it("validates redirect targets against the same allowlist", () => {
    expect(validateRedirect("https://internal.corp/x")).toEqual({ ok: false, reason: "host_not_allowlisted" });
    expect(validateRedirect("https://youtu.be/dQw4w9WgXcQ")).toMatchObject({ ok: true });
  });
});

describe("validateGenericHttpsUrl", () => {
  it("accepts an ordinary https URL and normalizes a trailing dot", () => {
    expect(validateGenericHttpsUrl("https://example.com/about")).toEqual({ ok: true, host: "example.com", url: "https://example.com/about" });
    expect(validateGenericHttpsUrl("https://example.com./about")).toMatchObject({ ok: true, host: "example.com" });
  });
  it("rejects IP literals, internal names (with or without trailing dot), http, credentials and ports", () => {
    expect(validateGenericHttpsUrl("https://127.0.0.1/")).toEqual({ ok: false, reason: "ip_literal_host" });
    expect(validateGenericHttpsUrl("https://[::1]/")).toEqual({ ok: false, reason: "ip_literal_host" });
    expect(validateGenericHttpsUrl("https://localhost/")).toEqual({ ok: false, reason: "single_label_host" });
    expect(validateGenericHttpsUrl("https://app.localhost/")).toEqual({ ok: false, reason: "internal_host" });
    expect(validateGenericHttpsUrl("https://db.internal/")).toEqual({ ok: false, reason: "internal_host" });
    expect(validateGenericHttpsUrl("https://db.internal./")).toEqual({ ok: false, reason: "internal_host" });
    for (const host of ["printer.local", "x.localdomain", "router.home", "nas.lan", "a.b.local"]) {
      expect(validateGenericHttpsUrl(`https://${host}/`), host).toEqual({ ok: false, reason: "internal_host" });
    }
    expect(validateGenericHttpsUrl("https://:pw@example.com/")).toEqual({ ok: false, reason: "credentials_in_url" });
    expect(validateGenericHttpsUrl("https://user@example.com/")).toEqual({ ok: false, reason: "credentials_in_url" });
    // lookalikes that merely END in these words are ordinary hosts
    expect(validateGenericHttpsUrl("https://notlocal.com/")).toMatchObject({ ok: true });
    expect(validateGenericHttpsUrl("https://homelan.example.com/")).toMatchObject({ ok: true });
    expect(validateGenericHttpsUrl("http://example.com/")).toEqual({ ok: false, reason: "not_https" });
    expect(validateGenericHttpsUrl("https://a:b@example.com/")).toEqual({ ok: false, reason: "credentials_in_url" });
    expect(validateGenericHttpsUrl("https://example.com:444/")).toEqual({ ok: false, reason: "non_default_port" });
  });
});

describe("duplicate query parameters cannot hide a conflict", () => {
  it("rejects two different Vimeo hashes in the query, and a malformed second one", () => {
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123&h=ffffff9999")).toEqual({ ok: false, reason: "conflicting_vimeo_hash" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123&h=zz")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=zz&h=abcdef0123")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123?h=abcdef0123&h=ffffff9999")).toEqual({ ok: false, reason: "conflicting_vimeo_hash" });
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123&h=")).toEqual({ ok: false, reason: "invalid_video_id" });
  });
  it("still accepts repeated identical hashes and a matching path hash", () => {
    expect(validateVideoUrl("https://vimeo.com/123456?h=abcdef0123&h=abcdef0123")).toMatchObject({ ok: true, canonicalUrl: "https://vimeo.com/123456/abcdef0123" });
    expect(validateVideoUrl("https://vimeo.com/123456/abcdef0123?h=abcdef0123&h=abcdef0123")).toMatchObject({ ok: true, canonicalUrl: "https://vimeo.com/123456/abcdef0123" });
  });
  it("rejects more than one YouTube v parameter, even when they agree", () => {
    expect(validateVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&v=aaaaaaaaaaa")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&v=dQw4w9WgXcQ")).toEqual({ ok: false, reason: "invalid_video_id" });
    expect(validateVideoUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toMatchObject({ ok: true, videoId: "dQw4w9WgXcQ" });
  });
});

// Independent IPv6 reference (IANA IPv6 special-purpose address registry, entries inside global unicast), with its own arithmetic.
const REF_V6_SPECIAL = ["2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"];
const v6ToBig = (ip: string): bigint => {
  const [head, tail] = ip.split("::");
  const groups = (part: string | undefined) => (part ? part.split(":") : []);
  const h = groups(head);
  const t2 = ip.includes("::") ? groups(tail) : [];
  const all = ip.includes("::") ? [...h, ...Array(8 - h.length - t2.length).fill("0"), ...t2] : h;
  return all.reduce((acc, g) => (acc << 16n) | BigInt(parseInt(g, 16)), 0n);
};
const bigToV6 = (n: bigint): string => Array.from({ length: 8 }, (_, i) => ((n >> BigInt(16 * (7 - i))) & 0xffffn).toString(16)).join(":");
const v6Range = (cidr: string): [bigint, bigint] => {
  const [base, bits] = cidr.split("/");
  const size = 1n << BigInt(128 - Number(bits));
  const lo = (v6ToBig(base!) / size) * size;
  return [lo, lo + size - 1n];
};
const GLOBAL_UNICAST = v6Range("2000::/3");
const expectedPublicV6 = (n: bigint) =>
  n >= GLOBAL_UNICAST[0] && n <= GLOBAL_UNICAST[1] && !REF_V6_SPECIAL.some((c) => {
    const [lo, hi] = v6Range(c);
    return n >= lo && n <= hi;
  });

describe("isPublicIp: IPv6 boundaries against an independent reference, including the neighbours", () => {
  it("the helper arithmetic itself is right", () => {
    expect(bigToV6(v6ToBig("2001:db8::1"))).toBe("2001:db8:0:0:0:0:0:1");
    expect(v6Range("2001:db8::/32")).toEqual([v6ToBig("2001:db8::"), v6ToBig("2001:db8:ffff:ffff:ffff:ffff:ffff:ffff")]);
    expect(v6Range("2000::/3")[1]).toBe(v6ToBig("3fff:ffff:ffff:ffff:ffff:ffff:ffff:ffff"));
  });
  for (const cidr of [...REF_V6_SPECIAL, "2000::/3"]) {
    const [lo, hi] = v6Range(cidr);
    it(`classifies both edges and both neighbours of ${cidr} exactly as the reference does`, () => {
      for (const n of [lo - 1n, lo, lo + 1n, hi - 1n, hi, hi + 1n]) {
        if (n < 0n || n >= 1n << 128n) continue;
        expect(isPublicIp(bigToV6(n)), bigToV6(n)).toBe(expectedPublicV6(n));
      }
    });
  }
  it("a /31 or /33 mistake in any special range would change a neighbour's answer", () => {
    // 2001:db9:: is just outside 2001:db8::/32 and must stay public; 2001:200:: is just outside 2001::/23.
    expect(isPublicIp("2001:db9::")).toBe(true);
    expect(isPublicIp("2001:db7:ffff:ffff:ffff:ffff:ffff:ffff")).toBe(true);
    expect(isPublicIp("2001:200::")).toBe(true);
    expect(isPublicIp("2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff")).toBe(false);
    expect(isPublicIp("2003::")).toBe(true);
    expect(isPublicIp("2001:ffff:ffff:ffff:ffff:ffff:ffff:ffff")).toBe(true);
    expect(isPublicIp("3fff:1000::")).toBe(true);
    expect(isPublicIp("3ffe:ffff:ffff:ffff:ffff:ffff:ffff:ffff")).toBe(true);
  });
});

describe("isPublicIp: every IPv4 boundary through v4-mapped IPv6, dotted and hexadecimal", () => {
  const mapped = (n: number) => ({
    dotted: `::ffff:${toIp(n)}`,
    hex: `::ffff:${(Math.floor(n / 65536)).toString(16)}:${(n % 65536).toString(16)}`,
    upper: `::FFFF:${(Math.floor(n / 65536)).toString(16).toUpperCase()}:${(n % 65536).toString(16).toUpperCase()}`,
  });
  for (const cidr of EXPECTED_BLOCKED_IPV4) {
    const [lo, hi] = range(cidr);
    it(`agrees with the reference at the edges and neighbours of ${cidr}`, () => {
      for (const n of [lo - 1, lo, hi, hi + 1]) {
        if (n < 0 || n > 2 ** 32 - 1) continue;
        const want = !blockedByAny(n);
        const forms = mapped(n);
        for (const [name, ip] of Object.entries(forms)) expect(isPublicIp(ip), `${name} ${ip}`).toBe(want);
        expect(isPublicIp(toIp(n)), toIp(n)).toBe(want);
      }
    });
  }
});
