import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { describe, expect, test } from "vitest";
import { handleClerkWebhook } from "./webhook";

const SECRET = `whsec_${Buffer.from("test-secret-bytes-0123456789abcdef").toString("base64")}`;
const env = { CLERK_WEBHOOK_SIGNING_SECRET: SECRET };

function signed(body: object, { id = "msg_1", timestamp = Math.floor(Date.now() / 1000), secret = SECRET } = {}) {
  const raw = JSON.stringify(body);
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const signature = createHmac("sha256", key).update(`${id}.${timestamp}.${raw}`).digest("base64");
  return new NextRequest("http://localhost/api/webhooks/clerk", {
    method: "POST",
    headers: { "svix-id": id, "svix-timestamp": String(timestamp), "svix-signature": `v1,${signature}`, "content-type": "application/json" },
    body: raw,
  });
}
const userDeleted = { type: "user.deleted", data: { id: "user_1", deleted: true, object: "user" } };

describe("handleClerkWebhook", () => {
  test("accepts a correctly signed event", async () => {
    const response = await handleClerkWebhook(signed(userDeleted), env);
    expect(response.status).toBe(200);
  });
  test("rejects a bad signature", async () => {
    const other = `whsec_${Buffer.from("a-different-secret-0123456789abcd").toString("base64")}`;
    expect((await handleClerkWebhook(signed(userDeleted, { secret: other }), env)).status).toBe(400);
  });
  test("rejects a tampered body", async () => {
    const good = signed(userDeleted);
    const tampered = new NextRequest(good.url, { method: "POST", headers: good.headers, body: JSON.stringify({ ...userDeleted, data: { id: "user_2" } }) });
    expect((await handleClerkWebhook(tampered, env)).status).toBe(400);
  });
  test("rejects a stale timestamp (replay window)", async () => {
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect((await handleClerkWebhook(signed(userDeleted, { timestamp: old }), env)).status).toBe(400);
  });
  test("rejects a request with no signature headers", async () => {
    const bare = new NextRequest("http://localhost/api/webhooks/clerk", { method: "POST", body: JSON.stringify(userDeleted) });
    expect((await handleClerkWebhook(bare, env)).status).toBe(400);
  });
  test("fails closed with 500 when the signing secret is not configured", async () => {
    expect((await handleClerkWebhook(signed(userDeleted), {})).status).toBe(500);
  });
  test("never echoes verification details", async () => {
    const response = await handleClerkWebhook(signed(userDeleted, { timestamp: 1 }), env);
    expect(await response.text()).toBe("");
  });
});
