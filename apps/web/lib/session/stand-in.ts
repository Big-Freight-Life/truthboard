import { createPrivateKey, sign } from "node:crypto";
import { STAND_IN_COOKIE, isStandInEnabled } from "./stand-in-gate";

export { STAND_IN_COOKIE, isStandInEnabled };

/** The leak check scans production output for this exact string. It must appear in this file only. */
export const STAND_IN_MARKER = "truthboard:stand-in-session-provider";
// Must match convex/identity/authProviders.ts (a test asserts they do).
export const STAND_IN_ISSUER = "https://stand-in.truthboard.invalid";
export const STAND_IN_APPLICATION_ID = "truthboard-stand-in";

const TOKEN_LIFETIME_SECONDS = 3600;
const SUBJECT = /^[a-z0-9][a-z0-9-]{0,63}$/;

type Env = Record<string, string | undefined>;

const noStore = { "Cache-Control": "no-store" };
const notFound = () => new Response(null, { status: 404, headers: noStore });
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { ...noStore, ...headers } });

const base64url = (value: string | Buffer) => Buffer.from(value).toString("base64url");

/** Identity claims only. The role is never minted here; Convex reads it from its own database. */
function mintToken(subject: string, privateJwk: string): string {
  const jwk = JSON.parse(privateJwk) as Record<string, string>;
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid: jwk.kid }));
  const payload = base64url(
    JSON.stringify({ iss: STAND_IN_ISSUER, aud: STAND_IN_APPLICATION_ID, sub: subject, iat: now, exp: now + TOKEN_LIFETIME_SECONDS }),
  );
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: createPrivateKey({ key: jwk, format: "jwk" }),
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${base64url(signature)}`;
}

const cookieAttributes = "Path=/; HttpOnly; SameSite=Strict";

export async function handleStandIn(request: Request, env: Env): Promise<Response> {
  if (!isStandInEnabled(env)) return notFound();

  if (request.method === "GET") {
    const match = new RegExp(`(?:^|;\\s*)${STAND_IN_COOKIE}=([^;]+)`).exec(request.headers.get("cookie") ?? "");
    return json({ token: match?.[1] ?? null });
  }
  if (request.method === "DELETE") {
    return json({ ok: true }, 200, { "Set-Cookie": `${STAND_IN_COOKIE}=; ${cookieAttributes}; Max-Age=0` });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return json({ error: "cross_site" }, 403);

  const body = (await request.json().catch(() => null)) as { subject?: unknown } | null;
  const subject = body?.subject;
  if (typeof subject !== "string" || !SUBJECT.test(subject)) return json({ error: "bad_subject" }, 400);

  const privateJwk = env.TRUTHBOARD_STAND_IN_PRIVATE_JWK;
  if (!privateJwk) return json({ error: "stand_in_key_missing" }, 500);

  const token = mintToken(subject, privateJwk);
  return json({ ok: true }, 200, { "Set-Cookie": `${STAND_IN_COOKIE}=${token}; ${cookieAttributes}; Max-Age=${TOKEN_LIFETIME_SECONDS}` });
}
