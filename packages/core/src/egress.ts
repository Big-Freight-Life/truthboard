/** IPv4 special-purpose and deployment-specific ranges that are never valid outbound targets. */
export const BLOCKED_IPV4_CIDRS = [
  "0.0.0.0/8", // "this network"
  "10.0.0.0/8", // private
  "100.64.0.0/10", // carrier-grade NAT (also Alibaba metadata 100.100.100.200)
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local (cloud metadata 169.254.169.254)
  "172.16.0.0/12", // private
  "192.0.0.0/24", // IETF protocol assignments
  "192.0.2.0/24", // documentation
  "192.88.99.0/24", // deprecated 6to4 relay
  "192.168.0.0/16", // private
  "198.18.0.0/15", // benchmarking
  "198.51.100.0/24", // documentation
  "203.0.113.0/24", // documentation
  "224.0.0.0/4", // multicast
  "240.0.0.0/4", // reserved (includes broadcast)
  "168.63.129.16/32", // Azure platform services (deployment-specific)
] as const;

/** IPv6 ranges blocked inside the otherwise-allowed global unicast block 2000::/3. */
export const BLOCKED_IPV6_CIDRS = [
  "2001::/23", // IETF protocol assignments (includes benchmarking 2001:2::/48)
  "2001:db8::/32", // documentation
  "2002::/16", // 6to4
  "3fff::/20", // documentation
] as const;

/** IPv6 ranges outside 2000::/3 are blocked wholesale; listed here for documentation and tests. */
export const BLOCKED_IPV6_OUTSIDE_GLOBAL = [
  "::/96", // unspecified, loopback, IPv4-compatible
  "64:ff9b::/96", // NAT64
  "64:ff9b:1::/48", // local-use NAT64
  "100::/64", // discard-only
  "5f00::/16", // SRv6 SIDs
  "fc00::/7", // unique local
  "fe80::/10", // link-local
  "fec0::/10", // deprecated site-local
  "ff00::/8", // multicast
] as const;

function parseIPv4(s: string): number | null {
  const parts = s.split(".");
  if (parts.length !== 4) return null;
  let v = 0;
  for (const p of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    v = v * 256 + n;
  }
  return v;
}

/** Parse an IPv6 literal into a 128-bit BigInt, or null. */
function parseIPv6(input: string): bigint | null {
  if (input.includes("%")) return null;
  let s = input.toLowerCase();
  if (s.includes(".")) {
    const idx = s.lastIndexOf(":");
    const v4 = parseIPv4(s.slice(idx + 1));
    if (idx < 0 || v4 === null) return null;
    s = `${s.slice(0, idx)}:${Math.floor(v4 / 65536).toString(16)}:${(v4 % 65536).toString(16)}`;
  }
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const toGroups = (h: string) => (h === "" ? [] : h.split(":"));
  const head = toGroups(halves[0]!);
  const rest = halves.length === 2 ? toGroups(halves[1]!) : [];
  const missing = 8 - head.length - rest.length;
  if ((halves.length === 2 && missing < 1) || (halves.length === 1 && missing !== 0)) return null;
  const all = halves.length === 2 ? [...head, ...new Array(missing).fill("0"), ...rest] : head;
  const groups = all.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  if (groups.some(Number.isNaN)) return null;
  return groups.reduce((acc, g) => (acc << 16n) | BigInt(g), 0n);
}

function inV4Cidr(ip: number, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const bits = Number(bitsRaw);
  const b = parseIPv4(base!)!;
  const size = 2 ** (32 - bits);
  return Math.floor(ip / size) === Math.floor(b / size);
}

function inV6Cidr(ip: bigint, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const shift = BigInt(128 - Number(bitsRaw));
  return ip >> shift === parseIPv6(base!)! >> shift;
}

const V6_MAPPED_PREFIX = 0xffffn; // ::ffff:0:0/96

/** True only for globally routable public addresses. Anything unparseable is false. */
export function isPublicIp(ip: string): boolean {
  const ipv4 = parseIPv4(ip);
  if (ipv4 !== null) {
    return !BLOCKED_IPV4_CIDRS.some((c) => inV4Cidr(ipv4, c));
  }
  const v = parseIPv6(ip);
  if (v !== null) {
    if (v >> 32n === V6_MAPPED_PREFIX) {
      const embedded = Number(v & 0xffffffffn);
      return !BLOCKED_IPV4_CIDRS.some((c) => inV4Cidr(embedded, c));
    }
    if (v >> 125n !== 1n) return false; // only global unicast 2000::/3 can be public
    return !BLOCKED_IPV6_CIDRS.some((c) => inV6Cidr(v, c));
  }
  return false;
}

export type PinResult = { ok: true; address: string } | { ok: false; reason: string };

/**
 * DNS-rebinding defence (spec 11.3): ALL resolved addresses must be public, and the
 * caller must connect to the returned address, never re-resolving the hostname.
 */
export function pickPinnedAddress(resolved: string[]): PinResult {
  if (resolved.length === 0) return { ok: false, reason: "no_addresses" };
  const bad = resolved.find((a) => !isPublicIp(a));
  if (bad !== undefined) return { ok: false, reason: `non_public_address:${bad}` };
  return { ok: true, address: resolved[0]! };
}

export type VideoProvider = "youtube" | "vimeo";

export type VideoUrlResult =
  | { ok: true; provider: VideoProvider; videoId: string; canonicalUrl: string }
  | { ok: false; reason: string };

const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_HASH = /^[A-Za-z0-9]{6,32}$/;

/** Parse an https URL and return it with a normalized host (single trailing dot removed). */
function parseHttps(raw: string): { url: URL; host: string } | { error: string } {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { error: "invalid_url" };
  }
  if (u.protocol !== "https:") return { error: "not_https" };
  if (u.username || u.password) return { error: "credentials_in_url" };
  if (u.port !== "") return { error: "non_default_port" };
  return { url: u, host: u.hostname.replace(/\.$/, "") };
}

/** Allowlisted video links only (spec 4a). Returns a canonical form. */
export function validateVideoUrl(raw: string): VideoUrlResult {
  const parsed = parseHttps(raw);
  if ("error" in parsed) return { ok: false, reason: parsed.error };
  const { url: u, host } = parsed;
  const segs = u.pathname.split("/").filter(Boolean);

  if (YT_HOSTS.has(host)) {
    let id: string | undefined;
    if (host === "youtu.be") id = segs[0];
    else if (segs[0] === "watch") {
      // More than one `v` is ambiguous (which video did the candidate mean?), so it is rejected rather than first-wins.
      const all = u.searchParams.getAll("v");
      if (all.length > 1) return { ok: false, reason: "invalid_video_id" };
      id = all[0];
    }
    else if (["shorts", "embed", "live"].includes(segs[0] ?? "")) id = segs[1];
    if (!id || !YT_ID.test(id)) return { ok: false, reason: "invalid_video_id" };
    return {
      ok: true,
      provider: "youtube",
      videoId: id,
      canonicalUrl: `https://www.youtube.com/watch?v=${id}`,
    };
  }

  if (VIMEO_HOSTS.has(host)) {
    const parts = host === "player.vimeo.com" ? (segs[0] === "video" ? segs.slice(1) : []) : segs;
    const id = parts[0];
    const pathHash = parts[1];
    const queryHashes = u.searchParams.getAll("h");
    if (!id || !/^\d+$/.test(id)) return { ok: false, reason: "invalid_video_id" };
    // Every hash value, in the path and in every `h` parameter, must be well formed and all must agree.
    for (const h of [pathHash, ...queryHashes]) {
      if (h !== undefined && !VIMEO_HASH.test(h)) return { ok: false, reason: "invalid_video_id" };
    }
    const hashes = [pathHash, ...queryHashes].filter((h): h is string => h !== undefined);
    if (new Set(hashes).size > 1) return { ok: false, reason: "conflicting_vimeo_hash" };
    const hash = hashes[0];
    return {
      ok: true,
      provider: "vimeo",
      videoId: id,
      canonicalUrl: hash ? `https://vimeo.com/${id}/${hash}` : `https://vimeo.com/${id}`,
    };
  }

  return { ok: false, reason: "host_not_allowlisted" };
}

/** A redirect target must itself pass the same allowlist (spec 4a, 11.3). */
export function validateRedirect(target: string): VideoUrlResult {
  return validateVideoUrl(target);
}

export type HttpsUrlResult = { ok: true; host: string; url: string } | { ok: false; reason: string };

/** Generic outbound links (company URLs, other links): https, no IP literals, no internal names. */
export function validateGenericHttpsUrl(raw: string): HttpsUrlResult {
  const parsed = parseHttps(raw);
  if ("error" in parsed) return { ok: false, reason: parsed.error };
  const { url: u, host } = parsed;
  const ipLiteral = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (parseIPv4(ipLiteral) !== null || parseIPv6(ipLiteral) !== null) return { ok: false, reason: "ip_literal_host" };
  if (!host.includes(".")) return { ok: false, reason: "single_label_host" };
  if (/(^|\.)(localhost|local|internal|localdomain|home|lan)$/.test(host)) {
    return { ok: false, reason: "internal_host" };
  }
  return { ok: true, host, url: u.toString() };
}
