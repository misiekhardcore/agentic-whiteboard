import { describe, expect, it } from "vitest";

import { MediaStorageError } from "../media";
import type { MediaStoragePort } from "../media";

export type MediaStorageFixture = {
  storage: MediaStoragePort;
};

async function expectRefusal(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(MediaStorageError);
    expect((error as MediaStorageError).code).toBe(code);
    return;
  }

  throw new Error(`Expected the media storage to refuse with ${code}`);
}

const bytes = (): ArrayBuffer => Uint8Array.from([1, 2, 3, 4]).buffer;

export function describeMediaStorageContract(
  name: string,
  createFixture: () => MediaStorageFixture,
): void {
  describe(name, () => {
    it("returns the bytes and the type it stored", async () => {
      const { storage } = createFixture();

      await storage.put({ key: "a", body: bytes(), contentType: "image/png" });
      const stored = await storage.read("a");

      expect(stored?.contentType).toBe("image/png");
      expect(new Uint8Array(await new Response(stored?.body).arrayBuffer())).toEqual(
        new Uint8Array(bytes()),
      );
    });

    it("lets one object be read twice", async () => {
      const { storage } = createFixture();
      await storage.put({ key: "a", body: bytes(), contentType: "image/png" });

      const [first, second] = await Promise.all([storage.read("a"), storage.read("a")]);

      expect(new Uint8Array(await new Response(first?.body).arrayBuffer())).toEqual(
        new Uint8Array(bytes()),
      );
      expect(new Uint8Array(await new Response(second?.body).arrayBuffer())).toEqual(
        new Uint8Array(bytes()),
      );
    });

    it("answers a key nobody stored with null", async () => {
      const { storage } = createFixture();

      await expect(storage.read("missing")).resolves.toBeNull();
    });

    it("answers a removed object with null", async () => {
      const { storage } = createFixture();
      await storage.put({ key: "a", body: bytes(), contentType: "image/png" });

      await storage.remove("a");

      await expect(storage.read("a")).resolves.toBeNull();
    });

    it("removes a key that was never stored without refusing", async () => {
      const { storage } = createFixture();

      await expect(storage.remove("missing")).resolves.toBeUndefined();
    });

    it("refuses an object with no bytes", async () => {
      const { storage } = createFixture();

      await expectRefusal(
        storage.put({ key: "empty", body: new ArrayBuffer(0), contentType: "image/png" }),
        "rejected",
      );
    });
  });
}
