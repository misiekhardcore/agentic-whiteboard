import {
  ALLOWED_MEDIA_TYPES,
  MAX_MEDIA_BYTES,
  MEDIA_SIZE_LIMIT_LABEL,
  MediaStorageError,
} from "@v2/contracts";
import type { Refusal } from "@v2/contracts";

import { refusal } from "../result";

const TYPE_LIST = "PNG, JPEG, GIF, WebP or AVIF";

export function mediaUploadRefusal({
  declaredType,
  bytes,
}: {
  declaredType: string;
  bytes: ArrayBuffer;
}): Refusal | null {
  if (!(ALLOWED_MEDIA_TYPES as readonly string[]).includes(declaredType)) {
    return refusal("unsupported-type", `Attach an image the editor can show: ${TYPE_LIST}.`);
  }

  if (bytes.byteLength === 0) {
    return refusal("invalid-input", "That file is empty.");
  }

  if (bytes.byteLength > MAX_MEDIA_BYTES) {
    return refusal("too-large", `That image is larger than ${MEDIA_SIZE_LIMIT_LABEL}.`);
  }

  return null;
}

export function mediaStorageRefusal(error: unknown): Refusal {
  if (error instanceof MediaStorageError) {
    return refusal("unavailable", error.message);
  }

  return refusal("unavailable", "The image could not be stored right now.");
}
