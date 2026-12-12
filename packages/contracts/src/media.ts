export type StoredMediaObject = {
  body: ReadableStream<Uint8Array>;
  contentType: string;
};

export type MediaStorageErrorCode = "not-configured" | "unreachable" | "rejected";

export class MediaStorageError extends Error {
  readonly code: MediaStorageErrorCode;

  constructor(code: MediaStorageErrorCode, message: string) {
    super(message);
    this.name = "MediaStorageError";
    this.code = code;
  }
}

export type MediaStoragePort = {
  put(input: { key: string; body: ArrayBuffer; contentType: string }): Promise<void>;
  read(key: string): Promise<StoredMediaObject | null>;
  remove(key: string): Promise<void>;
};

export const ALLOWED_MEDIA_TYPES = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
] as const;

export type AllowedMediaType = (typeof ALLOWED_MEDIA_TYPES)[number];

export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;

export const MEDIA_SIZE_LIMIT_LABEL = "10 MB";
