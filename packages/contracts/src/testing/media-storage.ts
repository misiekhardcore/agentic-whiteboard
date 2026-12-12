import { MediaStorageError } from "../media";
import type { MediaStoragePort, StoredMediaObject } from "../media";

export type SeedMediaObject = {
  key: string;
  bytes: ArrayBuffer;
  contentType: string;
};

type StoredObject = {
  bytes: ArrayBuffer;
  contentType: string;
};

const UNCONFIGURED = "An in-memory media storage stores no objects here.";

export function createInMemoryMediaStorage(
  options: { objects?: readonly SeedMediaObject[] } = {},
): MediaStoragePort {
  const objects = new Map<string, StoredObject>();

  for (const seed of options.objects ?? []) {
    objects.set(seed.key, { bytes: seed.bytes.slice(0), contentType: seed.contentType });
  }

  return {
    put({ key, body, contentType }) {
      if (body.byteLength === 0) {
        return Promise.reject(new MediaStorageError("rejected", "The object holds no bytes."));
      }

      objects.set(key, { bytes: body.slice(0), contentType });
      return Promise.resolve();
    },

    read(key): Promise<StoredMediaObject | null> {
      const stored = objects.get(key);
      if (stored === undefined) return Promise.resolve(null);

      return Promise.resolve({
        body: new Blob([stored.bytes.slice(0)]).stream(),
        contentType: stored.contentType,
      });
    },

    remove(key) {
      objects.delete(key);
      return Promise.resolve();
    },
  };
}

export function unconfiguredMediaStorage(): MediaStoragePort {
  const reject = (): Promise<never> =>
    Promise.reject(
      new MediaStorageError("not-configured", "This deployment does not store media."),
    );

  return { put: reject, read: reject, remove: reject };
}

export const IN_MEMORY_MEDIA_STORAGE_MESSAGE = UNCONFIGURED;
