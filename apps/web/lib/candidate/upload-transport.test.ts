import { afterEach, describe, expect, it, vi } from "vitest";
import { isAllowedUploadUrl, uploadToConvex } from "./upload-transport";

const CONVEX = "https://happy-animal-123.convex.cloud";
const OK = `${CONVEX}/api/storage/upload?token=abc`;

describe("upload url allow-list", () => {
  it("accepts only the app's Convex origin and the upload path", () => {
    expect(isAllowedUploadUrl(OK, CONVEX)).toBe(true);
    for (const bad of [
      "https://evil.example/api/storage/upload?token=abc", `${CONVEX}/other`, `${CONVEX}.evil.example/api/storage/upload`,
      "http://happy-animal-123.convex.cloud/api/storage/upload", `https://user:pw@happy-animal-123.convex.cloud/api/storage/upload`,
      "not a url", "", "https://happy-animal-123.convex.cloud:8443/api/storage/upload",
    ]) expect(isAllowedUploadUrl(bad, CONVEX), bad).toBe(false);
    expect(isAllowedUploadUrl(OK, "garbage")).toBe(false);
  });

  it("allows plain http only for a loopback deployment, never for a remote host", () => {
    const local = "http://127.0.0.1:3210";
    expect(isAllowedUploadUrl(`${local}/api/storage/upload?token=abc`, local)).toBe(true);
    const remote = "http://example.convex.cloud";
    expect(isAllowedUploadUrl(`${remote}/api/storage/upload?token=abc`, remote)).toBe(false);
  });
});

describe("uploadToConvex", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("never sends a request for a url outside the allow-list", async () => {
    const spy = vi.fn(); vi.stubGlobal("fetch", spy);
    expect(await uploadToConvex("https://evil.example/api/storage/upload", CONVEX, new Blob(["x"]))).toEqual({ ok: false, code: "upload_url_rejected" });
    expect(spy).not.toHaveBeenCalled();
  });
  it("posts the file once and returns the storage id", async () => {
    const spy = vi.fn(async () => new Response(JSON.stringify({ storageId: "kg1" }), { status: 200 })); vi.stubGlobal("fetch", spy);
    expect(await uploadToConvex(OK, CONVEX, new Blob(["hello"], { type: "text/plain" }))).toEqual({ ok: true, storageId: "kg1" });
    expect(spy).toHaveBeenCalledTimes(1);
    expect((spy.mock.calls[0] as unknown[])[0]).toBe(OK);
    expect((spy.mock.calls[0] as unknown[])[1]).toMatchObject({ method: "POST" });
  });
  it("reports failure for a bad status, a bad body, or a network error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 500 })));
    expect(await uploadToConvex(OK, CONVEX, new Blob(["x"]))).toEqual({ ok: false, code: "upload_failed" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })));
    expect(await uploadToConvex(OK, CONVEX, new Blob(["x"]))).toEqual({ ok: false, code: "upload_failed" });
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    expect(await uploadToConvex(OK, CONVEX, new Blob(["x"]))).toEqual({ ok: false, code: "upload_failed" });
  });
});
