import { ALLOWED_MEDIA_TYPES } from "@v2/contracts";
import type { Refusal } from "@v2/contracts";

import { refusal } from "../result";

export const AVATAR_MAX_BYTES = 512 * 1024;

const TYPE_LIST = "PNG, JPEG, GIF, WebP or AVIF";

export function avatarDataUrl({
  contentType,
  bytes,
}: {
  contentType: string;
  bytes: unknown;
}): string | Refusal {
  if (!(ALLOWED_MEDIA_TYPES as readonly string[]).includes(contentType)) {
    return refusal("unsupported-type", `Choose an image the app can show: ${TYPE_LIST}.`);
  }

  if (!(bytes instanceof ArrayBuffer)) {
    return refusal("invalid-input", "Attach the image to store.");
  }

  if (bytes.byteLength === 0) {
    return refusal("invalid-input", "That image is empty.");
  }

  if (bytes.byteLength > AVATAR_MAX_BYTES) {
    return refusal("too-large", "That picture is larger than 512 KB. Choose a smaller one.");
  }

  return `data:${contentType};base64,${Buffer.from(bytes).toString("base64")}`;
}

export function isRefusal(value: string | Refusal): value is Refusal {
  return typeof value !== "string";
}
