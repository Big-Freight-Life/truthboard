import { verifyWebhook } from "@clerk/nextjs/webhooks";
import type { NextRequest } from "next/server";

type Env = Record<string, string | undefined>;

const empty = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Verifies the Svix signature (and its 5-minute timestamp window) before looking at anything else.
 * Today it only acknowledges verified events; user deletion and sync arrive with the slices that own
 * those rules. It never sets a role. Failure bodies are empty so nothing about verification leaks.
 */
export async function handleClerkWebhook(request: NextRequest, env: Env): Promise<Response> {
  const signingSecret = env.CLERK_WEBHOOK_SIGNING_SECRET;
  if (!signingSecret) return empty(500);
  try {
    await verifyWebhook(request, { signingSecret });
  } catch {
    return empty(400);
  }
  return empty(200);
}
