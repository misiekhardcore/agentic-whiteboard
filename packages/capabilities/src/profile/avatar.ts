import type { Result } from "@v2/contracts";

import { imageRefusal } from "../media/rules";
import { refusal } from "../result";

export const AVATAR_MAX_BYTES = 512 * 1024;

export const AVATAR_SIZE_LIMIT_LABEL = "512 KB";

export function avatarImage({
  contentType,
  bytes,
}: {
  contentType: string;
  bytes: unknown;
}): Result<{ contentType: string; bytes: ArrayBuffer }> {
  if (!(bytes instanceof ArrayBuffer)) {
    return refusal("invalid-input", "Attach the image to store.");
  }

  const problem = imageRefusal({
    contentType,
    bytes,
    maxBytes: AVATAR_MAX_BYTES,
    sizeLimitLabel: AVATAR_SIZE_LIMIT_LABEL,
  });
  if (problem !== null) return problem;

  return { ok: true, contentType, bytes };
}
