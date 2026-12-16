import { createPrivateKey, randomBytes, sign } from "node:crypto";
import { STAND_IN_COOKIE, isStandInEnabled } from "./stand-in-gate";

export { STAND_IN_COOKIE, isStandInEnabled };

/** The leak check scans production output for this exact string. It must appear in this file only. */
export const STAND_IN_MARKER = "truthboard:stand-in-session-provider";
// Must match convex/identity/authProviders.ts (a test asserts they do).
export const STAND_IN_ISSUER = "https://stand-in.truthboard.invalid";
export const STAND_IN_APPLICATION_ID = "truthboard-stand-in";

const TOKEN_LIFETIME_SECONDS = 3600;
const SUBJECT = /^[a-z0-9][a-z0-9-]{0,63}$/;
// (J1) A plain work email for the stand-in's `email` claim: letters, digits and . _ + - only, so it holds no markup.
const EMAIL = /^[a-z0-9._+-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
/** The email as the stand-in token carries it (lower-cased), null when none was asked for, or "bad" when malformed. */
function emailClaim(raw: unknown): string | null | "bad" {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return "bad";
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && EMAIL.test(email) ? email : "bad";
}

type Env = Record<string, string | undefined>;

const noStore = { "Cache-Control": "no-store" };
const notFound = () => new Response(null, { status: 404, headers: noStore });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...noStore, ...headers } });

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/**
 * Identity claims only. The role is never minted here; Convex reads it from its own database. (J1) A local sign-in may
 * add a work email, marked verified as the real provider marks an email it confirmed.
 */
function mintToken(subject: string, privateJwk: string, email: string | null = null): string {
  const jwk = JSON.parse(privateJwk) as Record<string, string>;
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid: jwk.kid }));
  const payload = base64url(
    // (AC1) `sid` and `sat` name this sign-in session and when it started, as the provider's tokens do; Truthboard records
    // it on first use, and signing it out ends it.
    JSON.stringify({ iss: STAND_IN_ISSUER, aud: STAND_IN_APPLICATION_ID, sub: subject, iat: now, exp: now + TOKEN_LIFETIME_SECONDS, sid: `sess_${randomBytes(12).toString("base64url")}`, sat: now, ...(email ? { email, email_verified: true } : {}) }),
  );
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: createPrivateKey({ key: jwk, format: "jwk" }),
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${base64url(signature)}`;
}

const cookieAttributes = "Path=/; HttpOnly; SameSite=Strict";
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
// A path on this site only: no scheme, no "//", no query, no encoded or backslash tricks.
const LOCAL_PATH = /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?$|^\/$/;

// Subject and path are already validated (SUBJECT, LOCAL_PATH), so they hold no markup. No scripts: CSP stays strict.
function confirmPage(subject: string, href: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local test sign-in</title></head><body style="font:14px/20px system-ui,sans-serif;margin:48px auto;max-width:420px;padding:0 16px"><h1 style="font-size:20px;line-height:26px;margin:0 0 8px">Local test sign-in</h1><p style="margin:0 0 16px;color:#3A4452">Continue as the local test account <strong>${subject}</strong>?</p><a href="${href}" style="display:inline-block;padding:6px 12px;border-radius:4px;background:#0F3B31;color:#fff;text-decoration:none;font-weight:600">Continue as ${subject}</a></body></html>`;
  return new Response(html, { status: 200, headers: { ...noStore, "Content-Type": "text/html; charset=utf-8" } });
}

/**
 * Local development convenience: GET /api/test-session?as=<subject>&to=/candidate signs in as that stand-in subject and
 * redirects. It goes through the same minted token and cookie as the POST, so Convex still decides what the subject may see.
 * It exists only on a local dev server (stand-in enabled, TRUTHBOARD_LOCAL_ONLY=1, loopback host) and, like the rest of this
 * module, is dropped from production builds.
 *
 * The loopback check reads the Host header, which any client that can reach the port can set, so it is not a network
 * boundary. Bind the dev server to 127.0.0.1 (apps/web/README.md) so only this machine can reach it.
 */
function quickSignIn(request: Request, env: Env): Response {
  const url = new URL(request.url);
  if (env.TRUTHBOARD_LOCAL_ONLY !== "1" || !LOOPBACK_HOSTS.has(url.hostname)) return notFound();
  const subject = url.searchParams.get("as");
  const to = url.searchParams.get("to") ?? "/candidate";
  if (subject === null || !SUBJECT.test(subject)) return json({ error: "bad_subject" }, 400);
  if (!LOCAL_PATH.test(to)) return json({ error: "bad_destination" }, 400);
  const email = emailClaim(url.searchParams.get("email") ?? undefined);
  if (email === "bad") return json({ error: "bad_email" }, 400);
  // A link on another site must not be able to sign this browser in. A typed URL or a same-origin navigation signs in
  // directly. A top-level navigation from another site (a link in chat, email or another local app) gets a one-click
  // confirm page instead: no cookie is set until the person clicks, and that click is a same-origin request.
  const site = request.headers.get("sec-fetch-site");
  // Fetch metadata is required. Every current browser sends it to a loopback origin, so a request without it is not a
  // browser navigation (a script, curl, a proxy that strips it) and cannot be told apart from a forged one: refuse it.
  if (site === null) return json({ error: "fetch_metadata_required" }, 403);
  if (site !== "same-origin" && site !== "none") {
    const topLevel = request.headers.get("sec-fetch-mode") === "navigate" && request.headers.get("sec-fetch-dest") === "document";
    if (!topLevel) return json({ error: "cross_site" }, 403);
    return confirmPage(subject, `${url.pathname}?${new URLSearchParams({ as: subject, to, ...(email ? { email } : {}) }).toString()}`);
  }
  const privateJwk = env.TRUTHBOARD_STAND_IN_PRIVATE_JWK;
  if (!privateJwk) return json({ error: "stand_in_key_missing" }, 500);
  const token = mintToken(subject, privateJwk, email);
  return new Response(null, {
    status: 303,
    headers: { ...noStore, Location: to, "Set-Cookie": `${STAND_IN_COOKIE}=${token}; ${cookieAttributes}; Max-Age=${TOKEN_LIFETIME_SECONDS}` },
  });
}

export async function handleStandIn(request: Request, env: Env): Promise<Response> {
  if (!isStandInEnabled(env)) return notFound();

  if (request.method === "GET") {
    if (new URL(request.url).searchParams.has("as")) return quickSignIn(request, env);
    const match = new RegExp(`(?:^|;\\s*)${STAND_IN_COOKIE}=([^;]+)`).exec(request.headers.get("cookie") ?? "");
    return json({ token: match?.[1] ?? null });
  }
  if (request.method === "DELETE") {
    return json({ ok: true }, 200, { "Set-Cookie": `${STAND_IN_COOKIE}=; ${cookieAttributes}; Max-Age=0` });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return json({ error: "cross_site" }, 403);

  const body = (await request.json().catch(() => null)) as { subject?: unknown; email?: unknown } | null;
  const subject = body?.subject;
  if (typeof subject !== "string" || !SUBJECT.test(subject)) return json({ error: "bad_subject" }, 400);
  const email = emailClaim(body?.email);
  if (email === "bad") return json({ error: "bad_email" }, 400);

  const privateJwk = env.TRUTHBOARD_STAND_IN_PRIVATE_JWK;
  if (!privateJwk) return json({ error: "stand_in_key_missing" }, 500);

  const token = mintToken(subject, privateJwk, email);
  return json({ ok: true }, 200, { "Set-Cookie": `${STAND_IN_COOKIE}=${token}; ${cookieAttributes}; Max-Age=${TOKEN_LIFETIME_SECONDS}` });
}
