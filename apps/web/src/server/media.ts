import { MediaStorageError } from "@v2/contracts";
import type { MediaStoragePort, StoredMediaObject } from "@v2/contracts";

const DEFAULT_BUCKET = "media";

const NOT_CONFIGURED = "This deployment does not store media.";

type MediaEnvironment = Record<string, string | undefined>;

function valueOf(env: MediaEnvironment, name: string): string | undefined {
  const raw = env[name]?.trim();
  return raw === undefined || raw.length === 0 ? undefined : raw;
}

function unconfigured(): MediaStoragePort {
  const reject = (): Promise<never> =>
    Promise.reject(new MediaStorageError("not-configured", NOT_CONFIGURED));

  return { put: reject, read: reject, remove: reject };
}

function storageRefusal(status: number, action: string): MediaStorageError {
  if (status === 404) {
    return new MediaStorageError("not-configured", NOT_CONFIGURED);
  }

  if (status >= 500) {
    return new MediaStorageError("unreachable", `The media storage did not answer the ${action}.`);
  }

  return new MediaStorageError("rejected", `The media storage refused the ${action}.`);
}

function networkRefusal(action: string): MediaStorageError {
  return new MediaStorageError("unreachable", `The media storage did not answer the ${action}.`);
}

export function createSupabaseMediaStorage({
  storageUrl,
  serviceKey,
  bucket,
  fetch: send = globalThis.fetch,
}: {
  storageUrl: string;
  serviceKey: string;
  bucket: string;
  fetch?: typeof globalThis.fetch;
}): MediaStoragePort {
  const objectUrl = (key: string): string =>
    `${storageUrl.replace(/\/+$/, "")}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeURIComponent(key)}`;

  const headers = {
    authorization: `Bearer ${serviceKey}`,
    apikey: serviceKey,
  };

  return {
    async put({ key, body, contentType }) {
      let response: Response;

      try {
        response = await send(objectUrl(key), {
          method: "POST",
          headers: { ...headers, "content-type": contentType, "x-upsert": "false" },
          body,
        });
      } catch {
        throw networkRefusal("write");
      }

      if (!response.ok) throw storageRefusal(response.status, "write");
    },

    async read(key): Promise<StoredMediaObject | null> {
      let response: Response;

      try {
        response = await send(objectUrl(key), { headers, cache: "no-store" });
      } catch {
        throw networkRefusal("read");
      }

      if (response.status === 404) return null;
      if (!response.ok) throw storageRefusal(response.status, "read");
      if (response.body === null) return null;

      return {
        body: response.body,
        contentType: response.headers.get("content-type") ?? "application/octet-stream",
      };
    },

    async remove(key) {
      let response: Response;

      try {
        response = await send(objectUrl(key), { method: "DELETE", headers });
      } catch {
        throw networkRefusal("delete");
      }

      if (!response.ok && response.status !== 404) {
        throw storageRefusal(response.status, "delete");
      }
    },
  };
}

export function mediaStorage(env: MediaEnvironment = process.env): MediaStoragePort {
  const storageUrl = valueOf(env, "MEDIA_STORAGE_URL") ?? valueOf(env, "SUPABASE_URL");
  const serviceKey =
    valueOf(env, "SUPABASE_SECRET_KEY") ?? valueOf(env, "SUPABASE_SERVICE_ROLE_KEY");
  const bucket = valueOf(env, "MEDIA_BUCKET") ?? DEFAULT_BUCKET;

  if (storageUrl === undefined || serviceKey === undefined) return unconfigured();

  return createSupabaseMediaStorage({ storageUrl, serviceKey, bucket });
}
