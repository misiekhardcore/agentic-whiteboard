import { MediaStorageError } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { createSupabaseMediaStorage, mediaStorage } from "./media";

const bytes = (): ArrayBuffer => Uint8Array.from([1, 2, 3]).buffer;

function stubbed(response: Response | Error, calls: Request[] = []): typeof globalThis.fetch {
  return (input, init) => {
    calls.push(new Request(input, init));
    return response instanceof Error ? Promise.reject(response) : Promise.resolve(response);
  };
}

describe("the Supabase media storage adapter", () => {
  it("writes one object under the bucket and the key, without upsert", async () => {
    const calls: Request[] = [];
    const storage = createSupabaseMediaStorage({
      storageUrl: "http://storage.example",
      serviceKey: "service-key",
      bucket: "media",
      fetch: stubbed(new Response("{}"), calls),
    });

    await storage.put({ key: "media-1", body: bytes(), contentType: "image/png" });

    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.url).toBe("http://storage.example/storage/v1/object/media/media-1");
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer service-key");
    expect(calls[0]?.headers.get("x-upsert")).toBe("false");
    expect(calls[0]?.headers.get("content-type")).toBe("image/png");
  });

  it("answers a missing object with null, not a refusal", async () => {
    const storage = createSupabaseMediaStorage({
      storageUrl: "http://storage.example",
      serviceKey: "service-key",
      bucket: "media",
      fetch: stubbed(new Response(null, { status: 404 })),
    });

    await expect(storage.read("gone")).resolves.toBeNull();
  });

  it("reports a write into a missing bucket as not configured", async () => {
    const storage = createSupabaseMediaStorage({
      storageUrl: "http://storage.example",
      serviceKey: "service-key",
      bucket: "media",
      fetch: stubbed(new Response(null, { status: 404 })),
    });

    await expect(
      storage.put({ key: "a", body: bytes(), contentType: "image/png" }),
    ).rejects.toMatchObject({ code: "not-configured" });
  });

  it("reports a storage that did not answer as unreachable", async () => {
    const storage = createSupabaseMediaStorage({
      storageUrl: "http://storage.example",
      serviceKey: "service-key",
      bucket: "media",
      fetch: stubbed(new TypeError("connection refused")),
    });

    await expect(storage.read("a")).rejects.toBeInstanceOf(MediaStorageError);
    await expect(storage.read("a")).rejects.toMatchObject({ code: "unreachable" });
  });

  it("treats removing an object that is already gone as done", async () => {
    const storage = createSupabaseMediaStorage({
      storageUrl: "http://storage.example",
      serviceKey: "service-key",
      bucket: "media",
      fetch: stubbed(new Response(null, { status: 404 })),
    });

    await expect(storage.remove("gone")).resolves.toBeUndefined();
  });
});

describe("the deployment's media port", () => {
  it("answers 503 through an unconfigured port when the stack is not named", async () => {
    const port = mediaStorage({});

    await expect(port.read("a")).rejects.toMatchObject({
      code: "not-configured",
      message: "This deployment does not store media.",
    });
  });

  it("falls back to the stack's address and service key", async () => {
    const calls: Request[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = stubbed(new Response(null, { status: 404 }), calls);

    try {
      const port = mediaStorage({
        SUPABASE_URL: "http://stack.example",
        SUPABASE_SECRET_KEY: "secret",
        MEDIA_BUCKET: "pictures",
      });

      await expect(port.read("a")).resolves.toBeNull();
      expect(calls[0]?.url).toBe("http://stack.example/storage/v1/object/pictures/a");
    } finally {
      globalThis.fetch = original;
    }
  });
});
