import {
  ALLOWED_MEDIA_TYPES,
  MAX_MEDIA_BYTES,
  MEDIA_SIZE_LIMIT_LABEL,
  MEDIA_TYPE_LIST_LABEL,
  MediaStorageError,
} from "@v2/contracts";
import type { Refusal } from "@v2/contracts";

import { refusal } from "../result";

export function imageRefusal({
  contentType,
  bytes,
  maxBytes,
  sizeLimitLabel,
}: {
  contentType: string;
  bytes: ArrayBuffer;
  maxBytes: number;
  sizeLimitLabel: string;
}): Refusal | null {
  if (!(ALLOWED_MEDIA_TYPES as readonly string[]).includes(contentType)) {
    return refusal(
      "unsupported-type",
      `Choose an image the app can show: ${MEDIA_TYPE_LIST_LABEL}.`,
    );
  }

  if (bytes.byteLength === 0) {
    return refusal("invalid-input", "That image is empty.");
  }

  if (bytes.byteLength > maxBytes) {
    return refusal("too-large", `That image is larger than ${sizeLimitLabel}.`);
  }

  return null;
}

export function mediaUploadRefusal({
  declaredType,
  bytes,
}: {
  declaredType: string;
  bytes: ArrayBuffer;
}): Refusal | null {
  return imageRefusal({
    contentType: declaredType,
    bytes,
    maxBytes: MAX_MEDIA_BYTES,
    sizeLimitLabel: MEDIA_SIZE_LIMIT_LABEL,
  });
}

export function mediaStorageRefusal(error: unknown): Refusal {
  if (error instanceof MediaStorageError) {
    return refusal("unavailable", error.message);
  }

  return refusal("unavailable", "The image could not be stored right now.");
}
