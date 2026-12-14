import { Resolver as DnsResolver } from "node:dns/promises";
import { request as httpsRequest, type RequestOptions } from "node:https";
import { isIP } from "node:net";
import type { ClientRequest, IncomingMessage } from "node:http";
import { isPublicIp, pickPinnedAddress, validateGenericHttpsUrl } from "@truthboard/core";

export type EgressErrorCode = "invalid_url" | "invalid_options" | "ip_literal_host" | "host_not_allowlisted" | "dns_failed" | "blocked_address" | "redirect_invalid" | "too_many_redirects" | "request_failed" | "timeout" | "response_too_large";
export class EgressError extends Error {
  constructor(readonly code: EgressErrorCode, message: string = code, options?: ErrorOptions) {
    super(message, options);
    this.name = "EgressError";
  }
}

export interface EgressResponse { status: number; headers: IncomingMessage["headers"]; body: Uint8Array; bodyText: string; }
export interface EgressWireResponse { status: number; headers: Record<string, string | string[] | undefined>; body: AsyncIterable<Uint8Array> | Iterable<Uint8Array>; cancel(): void | Promise<void>; }
export interface EgressDependencies {
  resolve(hostname: string, signal: AbortSignal): Promise<string[]>;
  send(url: URL, pinnedAddress: string, signal: AbortSignal, post?: EgressPost): Promise<EgressWireResponse>;
}
export interface EgressPost { body: Uint8Array; headers: Record<string, string>; }
export interface EgressOptions { allowedHosts?: readonly string[]; maxBytes?: number; timeoutMs?: number; maxRedirects?: number; post?: EgressPost; signal?: AbortSignal; }

const DEFAULT_MAX_BYTES = 1_048_576;
const HARD_MAX_BYTES = 5 * 1_048_576;
const DEFAULT_TIMEOUT_MS = 10_000;
const HARD_TIMEOUT_MS = 30_000;
const HARD_MAX_REDIRECTS = 5;
const POST_HEADERS = new Set(["accept", "authorization", "content-type", "typesafe-danger-zone-images"]);

export interface DnsResolverLike {
  resolve4(hostname: string): Promise<string[] | undefined>;
  resolve6(hostname: string): Promise<string[] | undefined>;
  cancel(): void;
}

export function createDnsResolver(factory: () => DnsResolverLike = () => new DnsResolver()) {
  return async function resolvePublic(hostname: string, signal: AbortSignal): Promise<string[]> {
    const resolver = factory();
    let cancelled = false;
    const cancel = () => {
      if (!cancelled) { cancelled = true; resolver.cancel(); }
    };
    if (signal.aborted) { cancel(); throw new EgressError("timeout"); }
    signal.addEventListener("abort", cancel, { once: true });
    const addresses = (query: Promise<string[] | undefined>): Promise<string[]> => query.then((result): string[] => result ?? []).catch((error: unknown): string[] => {
      if ((error as NodeJS.ErrnoException).code === "ENODATA") return [];
      throw error;
    });
    const queries: [Promise<string[]>, Promise<string[]>] = [
      addresses(resolver.resolve4(hostname)),
      addresses(resolver.resolve6(hostname)),
    ];
    try {
      const [ipv4, ipv6] = await Promise.all(queries);
      return [...ipv4, ...ipv6];
    } catch (error) {
      // A failed family must not leave the sibling DNS request running in the background.
      cancel();
      await Promise.allSettled(queries);
      if (signal.aborted) throw new EgressError("timeout");
      throw new EgressError("dns_failed", "DNS lookup failed", { cause: error });
    } finally {
      signal.removeEventListener("abort", cancel);
    }
  };
}

export type PinnedHttpsRequest = (options: RequestOptions, callback: (response: IncomingMessage) => void) => ClientRequest;

export async function sendPinned(
  url: URL,
  address: string,
  signal: AbortSignal,
  request: PinnedHttpsRequest = (options, callback) => httpsRequest(options, callback),
  post?: EgressPost,
): Promise<EgressWireResponse> {
  const family = isIP(address);
  if (family !== 4 && family !== 6) throw new EgressError("blocked_address");
  return new Promise((resolve, reject) => {
    const options: RequestOptions = {
      protocol: "https:", hostname: url.hostname, port: Number(url.port || 443),
      path: `${url.pathname}${url.search}`, method: post ? "POST" : "GET", signal,
      // Node's HTTPS agent asks this callback for the socket address. Returning only
      // the validated address prevents a second DNS lookup between check and connect.
      lookup: (_hostname, options, callback) => {
        if (typeof options === "object" && options.all) callback(null, [{ address, family }]);
        else callback(null, address, family);
      },
      servername: url.hostname,
      headers: { accept: "*/*", "user-agent": "Truthboard-Egress/1", ...post?.headers },
    };
    const req = request(options, (res) => {
      resolve({
        status: res.statusCode ?? 0,
        headers: res.headers,
        body: res,
        cancel: async () => {
          const socket = req.socket;
          const closed = socket && !socket.closed ? new Promise<void>((done) => socket.once("close", () => done())) : Promise.resolve();
          res.destroy();
          req.destroy();
          await closed;
        },
      });
    });
    req.once("error", reject);
    const onAbort = () => req.destroy(signal.reason instanceof Error ? signal.reason : new Error("aborted"));
    req.once("close", () => signal.removeEventListener("abort", onAbort));
    signal.addEventListener("abort", onAbort, { once: true });
    req.end(post?.body);
  });
}

const productionDependencies: EgressDependencies = { resolve: createDnsResolver(), send: (url, ip, signal, post) => sendPinned(url, ip, signal, undefined, post) };
function normalizeAllowed(allowedHosts?: readonly string[]): Set<string> | undefined {
  return allowedHosts ? new Set(allowedHosts.map((host) => host.toLowerCase().replace(/\.$/, ""))) : undefined;
}
function parseTarget(raw: string, allow?: Set<string>): URL {
  let url: URL;
  try { url = new URL(raw); } catch (error) { throw new EgressError("invalid_url", "Invalid URL", { cause: error }); }
  const validated = validateGenericHttpsUrl(url.toString());
  if (!validated.ok) throw new EgressError(validated.reason === "ip_literal_host" ? "ip_literal_host" : "invalid_url", validated.reason);
  if (allow && !allow.has(validated.host.toLowerCase())) throw new EgressError("host_not_allowlisted");
  return new URL(validated.url);
}

function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new EgressError("timeout"));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new EgressError("timeout"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

interface NormalizedOptions {
  allowedHosts?: readonly string[];
  maxBytes: number;
  timeoutMs: number;
  maxRedirects: number;
}

function boundedInteger(name: string, value: number | undefined, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || value < minimum) throw new EgressError("invalid_options", `Invalid ${name}`);
  return Math.min(value, maximum);
}

function normalizeOptions(options: EgressOptions): NormalizedOptions {
  return {
    allowedHosts: options.allowedHosts,
    maxBytes: boundedInteger("maxBytes", options.maxBytes, DEFAULT_MAX_BYTES, 1, HARD_MAX_BYTES),
    timeoutMs: boundedInteger("timeoutMs", options.timeoutMs, DEFAULT_TIMEOUT_MS, 1, HARD_TIMEOUT_MS),
    maxRedirects: boundedInteger("maxRedirects", options.maxRedirects, HARD_MAX_REDIRECTS, 0, HARD_MAX_REDIRECTS),
  };
}

function declaredLength(headers: EgressWireResponse["headers"]): number | null {
  const raw = headers["content-length"];
  const text = Array.isArray(raw) ? raw[0] : raw;
  if (typeof text !== "string" || !/^\d+$/.test(text)) return null;
  const size = Number(text);
  return Number.isSafeInteger(size) ? size : Number.MAX_SAFE_INTEGER;
}

export function createEgressClient(dependencies: EgressDependencies = productionDependencies) {
  return async function fetchEgress(rawUrl: string, options: EgressOptions = {}): Promise<EgressResponse> {
    const config = normalizeOptions(options);
    if (options.post && (!options.allowedHosts?.length || options.post.body.byteLength > HARD_MAX_BYTES)) {
      throw new EgressError("invalid_options");
    }
    if (options.post && Object.keys(options.post.headers).some((name) => !POST_HEADERS.has(name.toLowerCase()))) {
      throw new EgressError("invalid_options");
    }
    const allow = normalizeAllowed(config.allowedHosts);
    let url = parseTarget(rawUrl, allow);
    if (options.post && (url.href !== "https://api.typesafe.ai/v1/systemone" || allow?.size !== 1)) {
      throw new EgressError("invalid_options");
    }
    const controller = new AbortController();
    const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
    const timer = setTimeout(() => controller.abort(new EgressError("timeout")), config.timeoutMs);
    try {
      for (let redirectCount = 0; ; redirectCount++) {
        if (signal.aborted) throw new EgressError("timeout");
        let addresses: string[];
        try { addresses = await withAbort(dependencies.resolve(url.hostname, signal), signal); }
        catch (error) { if (error instanceof EgressError) throw error; throw new EgressError("dns_failed", "DNS lookup failed", { cause: error }); }
        const pin = pickPinnedAddress(addresses);
        if (!pin.ok || !isPublicIp(pin.address)) throw new EgressError("blocked_address", pin.ok ? "Invalid DNS address" : pin.reason);
        let wire: EgressWireResponse;
        try { wire = await withAbort(dependencies.send(url, pin.address, signal, options.post), signal); }
        catch (error) {
          if (signal.aborted) throw new EgressError("timeout");
          throw new EgressError("request_failed", "Outbound request failed", { cause: error });
        }
        const cancelWire = () => withAbort(Promise.resolve(wire.cancel()), signal);
        if ((declaredLength(wire.headers) ?? 0) > config.maxBytes) {
          await cancelWire();
          throw new EgressError("response_too_large");
        }
        const location = wire.headers.location;
        if (wire.status >= 300 && wire.status < 400 && location) {
          await cancelWire();
          if (options.post || redirectCount >= config.maxRedirects!) throw new EgressError("too_many_redirects");
          try { url = parseTarget(new URL(Array.isArray(location) ? location[0]! : location, url).toString(), allow); }
          catch (error) { if (error instanceof EgressError && ["host_not_allowlisted", "ip_literal_host"].includes(error.code)) throw error; throw new EgressError("redirect_invalid", "Redirect target rejected", { cause: error }); }
          continue;
        }
        // Start small (or at the declared length) and grow only as bytes arrive.
        // Capacity never exceeds the validated per-request hard cap.
        const declared = declaredLength(wire.headers);
        let body = new Uint8Array(Math.min(config.maxBytes, declared ?? Math.min(4096, config.maxBytes)));
        let size = 0;
        try {
          for await (const chunk of wire.body) {
            if (signal.aborted) throw new EgressError("timeout");
            const nextSize = size + chunk.byteLength;
            if (nextSize > config.maxBytes) throw new EgressError("response_too_large");
            if (nextSize > body.byteLength) {
              const capacity = Math.min(config.maxBytes, Math.max(nextSize, Math.max(1, body.byteLength * 2)));
              const grown = new Uint8Array(capacity);
              grown.set(body.subarray(0, size));
              body = grown;
            }
            body.set(chunk, size);
            size = nextSize;
          }
        } catch (error) {
          await cancelWire();
          if (error instanceof EgressError) throw error;
          if (signal.aborted) throw new EgressError("timeout");
          throw new EgressError("request_failed", "Response stream failed", { cause: error });
        }
        const resultBody = body.subarray(0, size);
        return { status: wire.status, headers: wire.headers, body: resultBody, bodyText: new TextDecoder().decode(resultBody) };
      }
    } finally { clearTimeout(timer); }
  };
}

// ---- DNS TXT lookup (J1: company domain verification). The only DNS-record read outside address pinning. ----

export interface TxtResolverLike {
  resolveTxt(hostname: string): Promise<string[][]>;
  cancel(): void;
}
export interface TxtOptions { timeoutMs?: number; factory?: () => TxtResolverLike }

const TXT_MAX_RECORDS = 20;
const TXT_MAX_RECORD_LENGTH = 2048;
const TXT_LABEL = /^(?!-)[a-z0-9_-]{1,63}(?<!-)$/;
const INTERNAL_SUFFIXES = ["localhost", "local", "internal", "intranet", "lan", "home", "corp", "invalid", "test", "onion"];

function validTxtName(name: string): boolean {
  if (!name || name.length > 253 || isIP(name) !== 0) return false;
  const labels = name.toLowerCase().split(".");
  if (labels.length < 2) return false;
  if (!labels.every((label) => TXT_LABEL.test(label))) return false;
  const last = labels.at(-1)!;
  if (/^\d+$/.test(last)) return false;
  return !INTERNAL_SUFFIXES.includes(last) && name.toLowerCase() !== "localhost";
}

/**
 * The TXT records of one public DNS name, through the system resolver, with a timeout (default 5 s, at most 30 s)
 * and caps (20 records, 2,048 characters each; longer records are dropped). No record or no such name is an empty
 * answer. IP literals, malformed names and internal names (localhost, .local, .internal and the like) are refused
 * before any query. It reads records only: nothing is connected to.
 */
export async function resolveTxt(name: string, options: TxtOptions = {}): Promise<string[][]> {
  const timeoutMs = options.timeoutMs ?? 5_000;
  if (!Number.isFinite(timeoutMs) || timeoutMs < 1 || timeoutMs > HARD_TIMEOUT_MS) throw new EgressError("invalid_options");
  if (!validTxtName(name)) throw new EgressError("invalid_url", "not a public DNS name");
  const resolver = (options.factory ?? (() => new DnsResolver()))();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      resolver.cancel();
      reject(new EgressError("timeout"));
    }, timeoutMs);
  });
  try {
    const records = await Promise.race([
      resolver.resolveTxt(name).catch((error: unknown): string[][] => {
        const errorCode = (error as NodeJS.ErrnoException).code;
        if (errorCode === "ENODATA" || errorCode === "ENOTFOUND") return [];
        throw new EgressError("dns_failed", "DNS lookup failed", { cause: error });
      }),
      timeout,
    ]);
    return records.filter((chunks) => chunks.join("").length <= TXT_MAX_RECORD_LENGTH).slice(0, TXT_MAX_RECORDS);
  } finally {
    clearTimeout(timer);
  }
}
