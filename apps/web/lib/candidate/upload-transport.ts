/**
 * The one place the browser sends a file: a POST to the Convex deployment's own storage upload endpoint, with the
 * one-time URL the backend issued (`documents.requestUpload`). It is exempt from the no-direct-egress lint rule
 * because it can reach nothing else: the URL must be on the app's Convex origin and be the upload path.
 */
export function isAllowedUploadUrl(uploadUrl: string, convexUrl: string): boolean {
  try {
    const target = new URL(uploadUrl);
    const allowed = new URL(convexUrl);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
    if (target.protocol !== "https:" && !(target.protocol === "http:" && loopback)) return false;
    return target.protocol === allowed.protocol && target.host === allowed.host && target.pathname === "/api/storage/upload" && !target.username && !target.password;
  } catch { return false; }
}

export type UploadResult = { ok: true; storageId: string } | { ok: false; code: "upload_url_rejected" | "upload_failed" };

export async function uploadToConvex(uploadUrl: string, convexUrl: string, file: Blob): Promise<UploadResult> {
  if (!isAllowedUploadUrl(uploadUrl, convexUrl)) return { ok: false, code: "upload_url_rejected" };
  try {
    const response = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
    if (!response.ok) return { ok: false, code: "upload_failed" };
    const body = (await response.json()) as { storageId?: unknown };
    return typeof body.storageId === "string" && body.storageId ? { ok: true, storageId: body.storageId } : { ok: false, code: "upload_failed" };
  } catch { return { ok: false, code: "upload_failed" }; }
}
